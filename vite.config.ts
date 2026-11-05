import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

/**
 * Identifiant de la compilation : inscrit dans l'interface (`__APP_BUILD__`) et dans `version.json`,
 * que l'interface relit pour savoir si une nouvelle version est en ligne (`src/ui/update.ts`).
 */
const build = process.env.ASTRA_BUILD ?? `${pkg.version}-${Date.now().toString(36)}`;

export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(build) },
  plugins: [
    {
      name: 'astra-version',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
      },
    },
  ],
  server: {
    host: true, // accessible depuis le téléphone sur le réseau local
    proxy: { '/api': 'http://localhost:5174' },
  },
});
