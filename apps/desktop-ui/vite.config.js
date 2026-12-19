import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/uploads': 'http://127.0.0.1:5000',
      '/bundled-help-videos': 'http://127.0.0.1:5000',
    },
  },
});
