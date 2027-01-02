// API-ul HTTP. Același cod rulează în producție (server/index.js) și în
// dezvoltare, montat în serverul Vite (vite.config.ts).
//
// Pentru jucători:
//   GET    /api/categories                 categoriile care se pot juca
//   GET    /api/generate?size=8&category=3 o integramă nouă, generată din bibliotecă
//   POST   /api/proposals                  propunere de cuvinte și, opțional, de categorie nouă
//
// Pentru admin (cu parolă):
//   GET    /api/admin/library              toate cuvintele și toate categoriile
//   POST   /api/admin/words                PUT/DELETE /api/admin/words/:id
//   POST   /api/admin/categories           PUT/DELETE /api/admin/categories/:id
//
// Parola de admin vine din variabila de mediu ADMIN_PASSWORD și se trimite în
// antetul „Authorization: Bearer …”. Fără variabilă, adminul e oprit complet.
import { timingSafeEqual } from 'node:crypto';
import { generatePuzzle, toAnswer } from './generate.js';
import { MIN_CATEGORY_WORDS } from './store.js';

const MAX_BODY = 32 * 1024;
const PROPOSALS_PER_HOUR = 10;
const MAX_WORDS_PER_PROPOSAL = 25;
/** O categorie nouă propusă trebuie să vină cu măcar atâtea cuvinte, altfel nu are cu ce porni. */
const MIN_WORDS_NEW_CATEGORY = 5;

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

function passwordOk(req, password) {
  const given = Buffer.from(String(req.headers.authorization ?? '').replace(/^Bearer /, ''));
  const expected = Buffer.from(password);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Curăță și verifică un cuvânt. Întoarce null dacă nu e valid. */
function parseWord(body) {
  if (!body || typeof body !== 'object') return null;
  const display = typeof body.display === 'string' ? body.display.trim().toUpperCase() : '';
  const clue = text(body.clue, 80);
  const answer = toAnswer(display);
  // Doar litere, 3–9: fără spații, cifre sau cratime, ca să încapă în grilă.
  if (!/^[A-Z]{3,9}$/.test(answer) || answer.length !== display.length) return null;
  if (clue.length < 3) return null;
  return { answer, display, clue };
}

function parseCategory(body) {
  if (!body || typeof body !== 'object') return null;
  const name = text(body.name, 30);
  if (name.length < 3) return null;
  return { name, description: text(body.description, 120) };
}

/** Limitează propunerile venite de la aceeași adresă, ca formularul să nu fie inundat. */
function proposalLimiter() {
  const seen = new Map();
  return (req) => {
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
    const now = Date.now();
    const recent = (seen.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= PROPOSALS_PER_HOUR) return false;
    recent.push(now);
    seen.set(ip, recent);
    if (seen.size > 5000) seen.clear();
    return true;
  };
}

/** Întoarce un handler care răspunde true dacă a tratat cererea. */
export function createApi(store, bank, adminPassword, userOf) {
  const allowProposal = proposalLimiter();

  async function propose(req, res) {
    const body = await readJson(req);
    if (!body || typeof body !== 'object' || !Array.isArray(body.words)) return send(res, 400, { error: 'invalid' });
    // Cu cont, propunerea e semnată cu numele contului, nu cu ce scrie în formular.
    const user = await userOf(req);
    const author = user ? user.displayName : text(body.author, 16) || 'anonim';
    const words = body.words.slice(0, MAX_WORDS_PER_PROPOSAL).map(parseWord);
    const bad = words.findIndex((w) => w === null);
    if (words.length === 0 || bad !== -1) return send(res, 400, { error: 'invalid_word', index: bad });

    if (!allowProposal(req)) return send(res, 429, { error: 'too_many' });

    const categories = await store.listCategories();
    let categoryId;
    if (Number.isInteger(body.categoryId)) {
      // Cuvinte pentru o categorie care există deja și e la vedere.
      if (!categories.some((c) => c.id === body.categoryId && c.status === 'active')) return send(res, 400, { error: 'invalid' });
      categoryId = body.categoryId;
    } else {
      const fresh = parseCategory(body.category);
      if (!fresh) return send(res, 400, { error: 'invalid_category' });
      if (words.length < MIN_WORDS_NEW_CATEGORY) return send(res, 400, { error: 'too_few_words', min: MIN_WORDS_NEW_CATEGORY });
      if (categories.some((c) => c.name.toLowerCase() === fresh.name.toLowerCase())) return send(res, 409, { error: 'category_exists' });
      categoryId = (await store.addCategory({ ...fresh, status: 'proposed', proposedBy: author })).id;
    }
    // Ce e deja în bibliotecă, cu aceeași definiție, nu se mai adaugă a doua oară.
    const existing = new Set((await store.listWords()).map((w) => `${w.answer}|${w.clue.toLowerCase()}`));
    let added = 0;
    for (const w of words) {
      if (existing.has(`${w.answer}|${w.clue.toLowerCase()}`)) continue;
      await store.addWord({ ...w, active: true, categoryId, status: 'proposed', proposedBy: author, proposerId: user?.id ?? null });
      added++;
    }
    return send(res, 201, { ok: true, added });
  }

  async function adminRoutes(req, res, parts) {
    const kind = parts[2];
    const id = parts[3] === undefined ? null : Number(parts[3]);
    if (id !== null && !Number.isInteger(id)) return send(res, 404, { error: 'not_found' });

    if (kind === 'library' && req.method === 'GET') {
      return send(res, 200, { words: await store.listWords(), categories: await store.listCategories(), minCategoryWords: MIN_CATEGORY_WORDS });
    }

    if (kind === 'words') {
      if (req.method === 'DELETE' && id !== null) {
        const ok = await store.deleteWord(id);
        await bank.refresh();
        return send(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' });
      }
      const body = await readJson(req);
      const word = parseWord(body);
      if (!word) return send(res, 400, { error: 'invalid' });
      const full = {
        ...word,
        active: body.active !== false,
        categoryId: Number.isInteger(body.categoryId) ? body.categoryId : null,
        status: body.status === 'proposed' ? 'proposed' : 'approved',
      };
      const row = id === null && req.method === 'POST' ? await store.addWord({ ...full, proposedBy: null }) : id !== null && req.method === 'PUT' ? await store.updateWord(id, full) : undefined;
      if (row === undefined) return send(res, 404, { error: 'not_found' });
      await bank.refresh();
      return send(res, row ? (id === null ? 201 : 200) : 404, row ?? { error: 'not_found' });
    }

    if (kind === 'categories') {
      if (req.method === 'DELETE' && id !== null) {
        const ok = await store.deleteCategory(id);
        await bank.refresh();
        return send(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' });
      }
      const body = await readJson(req);
      const category = parseCategory(body);
      if (!category) return send(res, 400, { error: 'invalid' });
      const status = ['active', 'hidden', 'proposed'].includes(body.status) ? body.status : 'active';
      const row = id === null && req.method === 'POST' ? await store.addCategory({ ...category, status, proposedBy: null }) : id !== null && req.method === 'PUT' ? await store.updateCategory(id, { ...category, status }) : undefined;
      if (row === undefined) return send(res, 404, { error: 'not_found' });
      await bank.refresh();
      return send(res, row ? (id === null ? 201 : 200) : 404, row ?? { error: 'not_found' });
    }

    return send(res, 404, { error: 'not_found' });
  }

  return async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { pathname } = url;
    if (!pathname.startsWith('/api/')) return false;

    try {
      if (pathname === '/api/categories' && req.method === 'GET') {
        send(res, 200, { categories: bank.categories() });
      } else if (pathname === '/api/generate' && req.method === 'GET') {
        const category = bank.category(Number(url.searchParams.get('category')));
        send(res, 200, generatePuzzle(bank.words(category?.id ?? null), Number(url.searchParams.get('size')), new Set(), category?.name));
      } else if (pathname === '/api/proposals' && req.method === 'POST') {
        await propose(req, res);
      } else if (pathname.startsWith('/api/admin/')) {
        if (!adminPassword) {
          send(res, 503, { error: 'admin_off' });
        } else if (!passwordOk(req, adminPassword)) {
          await new Promise((r) => setTimeout(r, 400)); // încetinește ghicitul parolei
          send(res, 401, { error: 'unauthorized' });
        } else {
          await adminRoutes(req, res, pathname.split('/').filter(Boolean));
        }
      } else {
        send(res, 404, { error: 'not_found' });
      }
    } catch (err) {
      const bad = err instanceof Error && err.message === 'invalid';
      if (!bad) console.error(err);
      if (!res.headersSent) send(res, bad ? 400 : 500, { error: bad ? 'invalid' : 'server' });
    }
    return true;
  };
}
