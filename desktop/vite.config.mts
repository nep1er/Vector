import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: local('../client'),
  plugins: [react()],
  resolve: {
    alias: { '#vector-bootstrap': local('./src/bootstrap.tsx') },
    dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'],
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    fs: { allow: [local('../client'), local('../resources'), local('./src')] },
  },
  build: { outDir: local('./dist-web'), emptyOutDir: true },
});
