// API-ul HTTP. Același cod rulează în producție (server/index.js) și în
// dezvoltare, montat în serverul Vite (vite.config.ts).
//
//   GET    /api/generate?size=8     o integramă nouă, generată din bibliotecă
//   GET    /api/admin/words         biblioteca întreagă            (cu parolă)
//   POST   /api/admin/words         adaugă un cuvânt               (cu parolă)
//   PUT    /api/admin/words/:id     modifică un cuvânt             (cu parolă)
//   DELETE /api/admin/words/:id     șterge un cuvânt               (cu parolă)
//
// Parola de admin vine din variabila de mediu ADMIN_PASSWORD și se trimite în
// antetul „Authorization: Bearer …”. Fără variabilă, adminul e oprit complet.
import { timingSafeEqual } from 'node:crypto';
import { generatePuzzle, toAnswer } from './generate.js';

const MAX_BODY = 16 * 1024;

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

/** Curăță și verifică un cuvânt venit din admin. Întoarce null dacă nu e valid. */
function parseWord(body) {
  if (!body || typeof body !== 'object') return null;
  const display = typeof body.display === 'string' ? body.display.trim().toUpperCase() : '';
  const clue = typeof body.clue === 'string' ? body.clue.replace(/[\u0000-\u001f]/g, ' ').trim() : '';
  const answer = toAnswer(display);
  // Doar litere, 3–9: fără spații, cifre sau cratime, ca să încapă în grilă.
  if (!/^[A-Z]{3,9}$/.test(answer) || answer.length !== display.length) return null;
  if (clue.length < 3 || clue.length > 80) return null;
  return { answer, display, clue, active: body.active !== false };
}

/** Întoarce un handler care răspunde true dacă a tratat cererea. */
export function createApi(store, bank, adminPassword) {
  return async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const { pathname } = url;
    if (!pathname.startsWith('/api/')) return false;

    try {
      if (pathname === '/api/generate' && req.method === 'GET') {
        return send(res, 200, generatePuzzle(bank.words(), Number(url.searchParams.get('size')))), true;
      }

      if (pathname.startsWith('/api/admin/')) {
        if (!adminPassword) return send(res, 503, { error: 'admin_off' }), true;
        if (!passwordOk(req, adminPassword)) {
          await new Promise((r) => setTimeout(r, 400)); // încetinește ghicitul parolei
          return send(res, 401, { error: 'unauthorized' }), true;
        }

        const parts = pathname.split('/').filter(Boolean); // ['api', 'admin', 'words', id?]
        if (parts[2] !== 'words') return send(res, 404, { error: 'not_found' }), true;
        const id = parts[3] === undefined ? null : Number(parts[3]);
        if (id !== null && !Number.isInteger(id)) return send(res, 404, { error: 'not_found' }), true;

        if (id === null && req.method === 'GET') return send(res, 200, { words: await store.listWords() }), true;

        if (id === null && req.method === 'POST') {
          const word = parseWord(await readJson(req));
          if (!word) return send(res, 400, { error: 'invalid' }), true;
          const row = await store.addWord(word);
          await bank.refresh();
          return send(res, 201, row), true;
        }

        if (id !== null && req.method === 'PUT') {
          const word = parseWord(await readJson(req));
          if (!word) return send(res, 400, { error: 'invalid' }), true;
          const row = await store.updateWord(id, word);
          await bank.refresh();
          return send(res, row ? 200 : 404, row ?? { error: 'not_found' }), true;
        }

        if (id !== null && req.method === 'DELETE') {
          const ok = await store.deleteWord(id);
          await bank.refresh();
          return send(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' }), true;
        }
      }

      return send(res, 404, { error: 'not_found' }), true;
    } catch (err) {
      const bad = err instanceof Error && err.message === 'invalid';
      if (!bad) console.error(err);
      if (!res.headersSent) send(res, bad ? 400 : 500, { error: bad ? 'invalid' : 'server' });
      return true;
    }
  };
}
