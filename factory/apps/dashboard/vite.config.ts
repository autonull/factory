import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev proxy target: must match the backend PORT (default 8091). Set
// VITE_BACKEND_PORT=<port> in the shell when PORT differs in factory/.env.
const backendPort = process.env.VITE_BACKEND_PORT ?? '8091';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': `http://127.0.0.1:${backendPort}`,
      '/ws': { target: `ws://127.0.0.1:${backendPort}`, ws: true },
    },
  },
});
