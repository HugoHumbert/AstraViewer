import { defineConfig } from '@playwright/test';

// Version statique (GitHub Pages) : compilée puis servie telle quelle, sans serveur d'API derrière.
export default defineConfig({
  testDir: 'e2e-static',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5176',
    channel: 'msedge',
    viewport: { width: 1400, height: 850 },
    locale: 'fr-FR',
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] },
  },
  webServer: {
    command: 'npx vite build --mode static && npx vite preview --mode static --outDir build/pages --port 5176 --strictPort',
    url: 'http://localhost:5176',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
