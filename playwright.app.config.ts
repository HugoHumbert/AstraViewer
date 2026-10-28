import { defineConfig } from '@playwright/test';

// Test de l'application de bureau (Electron) : `npm run test:app` (prépare `build/app`, puis lance ce test).
export default defineConfig({
  testDir: 'e2e-app',
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
});
