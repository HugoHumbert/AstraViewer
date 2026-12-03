import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Constantes de compilation de l'interface (`vite.config.ts`) : version avec serveur.
  define: { __STATIC__: 'false', __APP_BUILD__: JSON.stringify('test') },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
