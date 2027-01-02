import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// @ts-expect-error serverul e JavaScript simplu, fără tipuri
import { createApi } from './server/api.js';
// @ts-expect-error la fel
import { createStore, createWordBank } from './server/store.js';
// @ts-expect-error la fel
import { generatePuzzle } from './server/generate.js';
// @ts-expect-error la fel
import { attachLive } from './server/live.js';

/** Montează API-ul și duelurile live în serverul de dezvoltare, cu biblioteca ținută în memorie. */
function devApi(): Plugin {
  return {
    name: 'integrame-dev-api',
    async configureServer(server) {
      const store = await createStore(undefined);
      const bank = await createWordBank(store);
      // În dezvoltare, adminul merge doar dacă pornești serverul cu ADMIN_PASSWORD setat.
      const api = createApi(store, bank, process.env.ADMIN_PASSWORD);
      if (server.httpServer) {
        attachLive(
          server.httpServer,
          (size: number, count: number, categoryId: number | null) => {
            const used = new Set<string>();
            const title = bank.category(categoryId)?.name;
            return Array.from({ length: count }, () => {
              const puzzle = generatePuzzle(bank.words(categoryId), size, used, title);
              for (const w of puzzle.words) used.add(w.answer);
              return puzzle;
            });
          },
          bank.category,
        );
      }
      server.middlewares.use((req, res, next) => {
        api(req, res).then((handled: boolean) => !handled && next(), next);
      });
    },
  };
}

// host: true face jocul accesibil și de pe telefon, în aceeași rețea Wi-Fi.
export default defineConfig({
  plugins: [react(), devApi()],
  server: { host: true, port: 5173 },
});
