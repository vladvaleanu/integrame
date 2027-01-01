import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// @ts-expect-error serverul e JavaScript simplu, fără tipuri
import { createApi } from './server/api.js';
// @ts-expect-error la fel
import { createStore } from './server/store.js';
// @ts-expect-error la fel
import { attachLive } from './server/live.js';

/** Montează API-ul provocărilor și duelurile live în serverul de dezvoltare, cu date ținute în memorie. */
function devApi(): Plugin {
  return {
    name: 'integrame-dev-api',
    async configureServer(server) {
      const api = createApi(await createStore(undefined));
      if (server.httpServer) attachLive(server.httpServer);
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
