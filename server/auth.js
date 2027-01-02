// Autentificare și profiluri.
//
//   POST /api/auth/register   { username, password }       creează contul și deschide sesiunea
//   POST /api/auth/login      { username, password }
//   POST /api/auth/logout
//   GET  /api/me                                           contul curent sau { user: null }
//   PUT  /api/me              { displayName?, color? }
//   GET  /api/users/:username                              profil public, cu statistici
//   GET  /api/leaderboard                                  clasamentul după victorii
//   POST /api/solo-results    { title, ms, hints }         doar cu sesiune deschisă
//
// Prieteni (toate cer sesiune deschisă):
//   GET    /api/friends                    prieteni, cereri primite, cereri trimise
//   POST   /api/friends  { username }      trimite o cerere (sau o acceptă pe a celuilalt)
//   POST   /api/friends/:username/accept   acceptă o cerere primită
//   DELETE /api/friends/:username          șterge prietenul, refuză sau retrage cererea
//
// Parolele se păstrează doar ca hash scrypt cu sare. Sesiunea e un cookie httpOnly cu un
// identificator aleator; în baza de date se ține doar hash-ul lui, nu valoarea.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { MAX_FRIEND_LINKS } from './accounts.js';

const scryptAsync = promisify(scrypt);
const SESSION_DAYS = 30;
const COOKIE = 'sid';
const COLORS = ['orange', 'blue', 'purple', 'mint', 'yellow', 'pink'];
const MAX_BODY = 4 * 1024;
const LOGIN_TRIES = 10;
const LOGIN_WINDOW_MS = 10 * 60_000;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [scheme, salt, key] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const given = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(given, expected);
}

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function cookieValue(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('invalid'));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid'));
      }
    });
    req.on('error', reject);
  });
}

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Ce se poate arăta oricui despre un utilizator. Niciodată hash-ul parolei. */
const publicUser = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, color: u.color, createdAt: u.createdAt });

/**
 * @param isOnline (userId) => true dacă jucătorul are jocul deschis acum
 */
export function createAuth(accounts, countContributions, isOnline = () => false) {
  const failures = new Map();
  const ipOf = (req) => String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
  const blocked = (ip) => (failures.get(ip) ?? []).filter((t) => Date.now() - t < LOGIN_WINDOW_MS).length >= LOGIN_TRIES;
  const fail = (ip) => {
    failures.set(ip, [...(failures.get(ip) ?? []).filter((t) => Date.now() - t < LOGIN_WINDOW_MS), Date.now()]);
    if (failures.size > 5000) failures.clear();
  };

  /** Utilizatorul din spatele unei cereri (HTTP sau WebSocket), după cookie-ul de sesiune. */
  async function userOf(req) {
    const token = cookieValue(req, COOKIE);
    if (!token) return null;
    const id = await accounts.sessionUser(hashToken(token));
    const user = id === null ? null : await accounts.userById(id);
    return user ? publicUser(user) : null;
  }

  async function openSession(req, res, user, status) {
    const token = randomBytes(32).toString('base64url');
    await accounts.createSession(hashToken(token), user.id, Date.now() + SESSION_DAYS * 86_400_000);
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    send(res, status, { user: publicUser(user) }, { 'set-cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}` });
  }

  async function handle(req, res) {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const mine = pathname.startsWith('/api/auth/') || pathname === '/api/me' || pathname.startsWith('/api/users/') || pathname === '/api/leaderboard' || pathname === '/api/solo-results' || pathname === '/api/friends' || pathname.startsWith('/api/friends/');
    if (!mine) return false;

    try {
      if (pathname === '/api/auth/register' && req.method === 'POST') {
        const body = await readJson(req);
        const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
        const password = typeof body?.password === 'string' ? body.password : '';
        if (!/^[a-z0-9_.]{3,16}$/.test(username)) return send(res, 400, { error: 'bad_username' }), true;
        if (password.length < 8 || password.length > 100) return send(res, 400, { error: 'bad_password' }), true;
        const user = await accounts.createUser({ username, displayName: username, passwordHash: await hashPassword(password) });
        if (!user) return send(res, 409, { error: 'username_taken' }), true;
        await openSession(req, res, user, 201);
      } else if (pathname === '/api/auth/login' && req.method === 'POST') {
        const ip = ipOf(req);
        if (blocked(ip)) return send(res, 429, { error: 'too_many' }), true;
        const body = await readJson(req);
        const user = await accounts.userByUsername(typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '');
        // Aceeași eroare pentru „nu există” și „parolă greșită”, ca să nu se poată ghici numele de cont.
        if (!user || !(await verifyPassword(typeof body?.password === 'string' ? body.password : '', user.passwordHash))) {
          fail(ip);
          return send(res, 401, { error: 'bad_login' }), true;
        }
        await openSession(req, res, user, 200);
      } else if (pathname === '/api/auth/logout' && req.method === 'POST') {
        const token = cookieValue(req, COOKIE);
        if (token) await accounts.deleteSession(hashToken(token));
        send(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
      } else if (pathname === '/api/me' && req.method === 'GET') {
        send(res, 200, { user: await userOf(req) });
      } else if (pathname === '/api/me' && req.method === 'PUT') {
        const me = await userOf(req);
        if (!me) return send(res, 401, { error: 'unauthorized' }), true;
        const body = await readJson(req);
        const displayName = clean(body?.displayName, 16);
        if (body?.displayName !== undefined && displayName.length < 2) return send(res, 400, { error: 'bad_name' }), true;
        const updated = await accounts.updateUser(me.id, { displayName: displayName || undefined, color: COLORS.includes(body?.color) ? body.color : undefined });
        send(res, 200, { user: publicUser(updated) });
      } else if (pathname.startsWith('/api/users/') && req.method === 'GET') {
        const user = await accounts.userByUsername(decodeURIComponent(pathname.slice('/api/users/'.length)).toLowerCase());
        if (!user) return send(res, 404, { error: 'not_found' }), true;
        const stats = await accounts.profileStats(user.id);
        // Pentru cine e autentificat: ce legătură are cu acest profil (al lui, prieten, cerere în așteptare).
        const viewer = await userOf(req);
        const relation = !viewer ? 'none' : viewer.id === user.id ? 'self' : await accounts.relation(viewer.id, user.id);
        send(res, 200, { user: publicUser(user), stats: { ...stats, contributions: await countContributions(user.id) }, relation });
      } else if (pathname === '/api/friends' || pathname.startsWith('/api/friends/')) {
        const me = await userOf(req);
        if (!me) return send(res, 401, { error: 'unauthorized' }), true;
        const [, , , name, action] = pathname.split('/'); // '', 'api', 'friends', username?, 'accept'?

        if (!name && req.method === 'GET') {
          const lists = await accounts.friendsOf(me.id);
          const online = (u) => ({ ...u, online: isOnline(u.id) });
          return send(res, 200, { friends: lists.friends.map(online), incoming: lists.incoming.map(online), outgoing: lists.outgoing.map(online) }), true;
        }

        const body = name ? null : await readJson(req);
        const username = (name ? decodeURIComponent(name) : typeof body?.username === 'string' ? body.username : '').trim().toLowerCase();
        const other = await accounts.userByUsername(username);
        if (!other) return send(res, 404, { error: 'not_found' }), true;
        if (other.id === me.id) return send(res, 400, { error: 'self' }), true;

        if (!name && req.method === 'POST') {
          if ((await accounts.friendLinks(me.id)) >= MAX_FRIEND_LINKS) return send(res, 400, { error: 'too_many' }), true;
          send(res, 200, { result: await accounts.friendRequest(me.id, other.id) });
        } else if (action === 'accept' && req.method === 'POST') {
          const ok = await accounts.friendAccept(me.id, other.id);
          send(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' });
        } else if (!action && req.method === 'DELETE') {
          const ok = await accounts.friendRemove(me.id, other.id);
          send(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' });
        } else {
          send(res, 404, { error: 'not_found' });
        }
      } else if (pathname === '/api/leaderboard' && req.method === 'GET') {
        send(res, 200, { players: await accounts.leaderboard() });
      } else if (pathname === '/api/solo-results' && req.method === 'POST') {
        const me = await userOf(req);
        if (!me) return send(res, 401, { error: 'unauthorized' }), true;
        const body = await readJson(req);
        const ok = Number.isInteger(body?.ms) && body.ms > 0 && body.ms < 86_400_000 && Number.isInteger(body?.hints) && body.hints >= 0 && body.hints <= 10;
        if (!ok) return send(res, 400, { error: 'invalid' }), true;
        await accounts.recordSolo({ userId: me.id, title: clean(body.title, 40) || 'Integramă', ms: body.ms, hints: body.hints });
        send(res, 201, { ok: true });
      } else {
        send(res, 404, { error: 'not_found' });
      }
    } catch (err) {
      const bad = err instanceof Error && err.message === 'invalid';
      if (!bad) console.error(err);
      if (!res.headersSent) send(res, bad ? 400 : 500, { error: bad ? 'invalid' : 'server' });
    }
    return true;
  }

  return { handle, userOf };
}
