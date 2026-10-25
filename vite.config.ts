import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true, // accessible depuis le téléphone sur le réseau local
    proxy: { '/api': 'http://localhost:5174' },
  },
});
