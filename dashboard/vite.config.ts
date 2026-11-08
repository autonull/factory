import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  server: { port: 5173, strictPort: false, host: '0.0.0.0', allowedHosts: true },
  build: { outDir: 'dist', emptyOutDir: true },
});