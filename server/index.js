// Serverul de producție: servește jocul construit din dist/.
// Pe același proces și același port rulează API-ul și duelurile live (WebSocket, /ws); vezi server/app.js.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.env.PORT) || 3000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

async function fileFor(urlPath) {
  const safe = normalize(decodeURIComponent(urlPath)).replace(/^([/\\]|\.\.)+/, '');
  const full = join(DIST, safe);
  if (!full.startsWith(DIST)) return null;
  try {
    return (await stat(full)).isFile() ? full : null;
  } catch {
    return null;
  }
}

const app = await createApp({ databaseUrl: process.env.DATABASE_URL, adminPassword: process.env.ADMIN_PASSWORD });

const server = createServer(async (req, res) => {
  try {
    if (await app.handle(req, res)) return;

    const { pathname } = new URL(req.url ?? '/', 'http://localhost');

    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"ok":true}');
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }

    // Orice rută necunoscută primește index.html, ca linkurile din joc să meargă direct.
    const file = (await fileFor(pathname)) ?? join(DIST, 'index.html');
    const body = await readFile(file);
    const hashed = pathname.startsWith('/assets/');
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    console.error(err);
    res.writeHead(500);
    res.end('Eroare de server');
  }
});

app.attach(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Integrame ascultă pe portul ${PORT} (date: ${app.kind})`);
});
