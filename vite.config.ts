import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// @ts-expect-error serverul e JavaScript simplu, fără tipuri
import { createApp } from './server/app.js';

/**
 * Montează serverul jocului (API, conturi, dueluri live) în serverul de dezvoltare, cu datele
 * ținute în memorie. Adminul merge doar dacă pornești cu ADMIN_PASSWORD setat.
 */
function devServer(): Plugin {
  return {
    name: 'integrame-dev-server',
    async configureServer(server) {
      const app = await createApp({ databaseUrl: undefined, adminPassword: process.env.ADMIN_PASSWORD });
      if (server.httpServer) app.attach(server.httpServer);
      server.middlewares.use((req, res, next) => {
        app.handle(req, res).then((handled: boolean) => !handled && next(), next);
      });
    },
  };
}

// host: true face jocul accesibil și de pe telefon, în aceeași rețea Wi-Fi.
export default defineConfig({
  plugins: [react(), devServer()],
  server: { host: true, port: 5173 },
});
