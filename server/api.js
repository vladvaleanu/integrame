// API-ul provocărilor prin link. Același cod rulează în producție (server/index.js)
// și în dezvoltare, montat în serverul Vite (vite.config.ts).
//
//   POST /api/challenges               creează o provocare din cursa cuiva
//   GET  /api/challenges/:id           provocarea și încercările de până acum
//   POST /api/challenges/:id/attempts  salvează rezultatul unui duel contra ei

const MAX_BODY = 16 * 1024;
const HOUR_MS = 3_600_000;

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('prea mare'));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('json invalid'));
      }
    });
    req.on('error', reject);
  });
}

const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** Numele vine de la jucător: îl curățăm și îl scurtăm înainte să-l păstrăm. */
function cleanName(v) {
  const name = typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) : '';
  return name || 'anonim';
}

const DURATIONS = [120_000, 180_000, 300_000];

/** Setările duelului, alese de cel care trimite provocarea. Orice lipsește ia valoarea implicită. */
function parseSettings(v) {
  const s = v && typeof v === 'object' ? v : {};
  return { durationMs: DURATIONS.includes(s.durationMs) ? s.durationMs : 180_000, attacks: s.attacks !== false };
}

function parseChallenge(body) {
  if (!body || typeof body !== 'object') return null;
  const { puzzleId, totalMs, claims } = body;
  if (typeof puzzleId !== 'string' || !/^[a-z0-9-]{1,40}$/.test(puzzleId)) return null;
  if (!int(totalMs, 1, HOUR_MS)) return null;
  if (!Array.isArray(claims) || claims.length === 0 || claims.length > 60) return null;
  const clean = [];
  for (const c of claims) {
    if (!c || !int(c.word, 0, 99) || !int(c.atMs, 0, HOUR_MS)) return null;
    clean.push({ word: c.word, atMs: c.atMs });
  }
  return { puzzleId, creatorName: cleanName(body.name), totalMs, claims: clean, settings: parseSettings(body.settings) };
}

function parseAttempt(body) {
  if (!body || typeof body !== 'object') return null;
  const { mine, theirs, ms } = body;
  if (!int(mine, 0, 99) || !int(theirs, 0, 99) || !int(ms, 0, HOUR_MS)) return null;
  return { name: cleanName(body.name), mine, theirs, ms };
}

/** Întoarce un handler care răspunde true dacă a tratat cererea. */
export function createApi(store) {
  return async function handle(req, res) {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (!pathname.startsWith('/api/')) return false;

    try {
      const parts = pathname.split('/').filter(Boolean); // ['api', 'challenges', id?, 'attempts'?]
      if (parts[1] !== 'challenges') return send(res, 404, { error: 'not_found' }), true;
      const id = parts[2];
      if (id !== undefined && !/^[A-Za-z0-9_-]{4,20}$/.test(id)) return send(res, 404, { error: 'not_found' }), true;

      if (parts.length === 2 && req.method === 'POST') {
        const challenge = parseChallenge(await readJson(req));
        if (!challenge) return send(res, 400, { error: 'invalid' }), true;
        return send(res, 201, { id: await store.createChallenge(challenge) }), true;
      }

      if (parts.length === 3 && req.method === 'GET') {
        const challenge = await store.getChallenge(id);
        return send(res, challenge ? 200 : 404, challenge ?? { error: 'not_found' }), true;
      }

      if (parts.length === 4 && parts[3] === 'attempts' && req.method === 'POST') {
        const attempt = parseAttempt(await readJson(req));
        if (!attempt) return send(res, 400, { error: 'invalid' }), true;
        const ok = await store.addAttempt(id, attempt);
        return send(res, ok ? 201 : 404, ok ? { ok: true } : { error: 'not_found' }), true;
      }

      return send(res, 404, { error: 'not_found' }), true;
    } catch (err) {
      const bad = err instanceof Error && (err.message === 'prea mare' || err.message === 'json invalid');
      if (!bad) console.error(err);
      if (!res.headersSent) send(res, bad ? 400 : 500, { error: bad ? 'invalid' : 'server' });
      return true;
    }
  };
}
