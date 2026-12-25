import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, '.', '').API_PROXY_TARGET || 'http://localhost:4000';
  const proxy = { '/api': target, '/ws': { target, ws: true } };
  return { plugins: [react()], server: { port: 5173, proxy }, preview: { port: 4173, proxy } };
});
