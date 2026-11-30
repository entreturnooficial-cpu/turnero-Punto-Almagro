import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En desarrollo, /api va al servidor (server/, puerto 4000): front y API comparten origen y la cookie de sesión funciona sin CORS.
// VITE_API_PROXY cambia el destino (los tests e2e levantan su propia API en otro puerto).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Para compartir la app con un link temporal (npm run share): Vite solo acepta estos dominios además de localhost.
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      '/api': { target: process.env.VITE_API_PROXY ?? 'http://localhost:4000', changeOrigin: false },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    css: false,
  },
});
