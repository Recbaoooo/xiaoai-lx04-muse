import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/static/admin/',
  plugins: [react()],
  build: {
    outDir: '../static/admin',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8088',
      '/static': 'http://127.0.0.1:8088',
    },
  },
});
