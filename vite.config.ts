import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// host: true face jocul accesibil și de pe telefon, în aceeași rețea Wi-Fi.
export default defineConfig({
  plugins: [react()],
  server: { host: true, port: 5173 },
});
