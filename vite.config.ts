import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import pkg from './package.json' with { type: 'json' };

/**
 * Identifiant de la compilation : inscrit dans l'interface (`__APP_BUILD__`) et dans `version.json`,
 * que l'interface relit pour savoir si une nouvelle version est en ligne (`src/ui/update.ts`).
 */
const build = process.env.ASTRA_BUILD ?? `${pkg.version}-${Date.now().toString(36)}`;

/**
 * Version statique (`--mode static`, site sans serveur publié sur GitHub Pages) : le navigateur fait
 * ce que faisait le serveur (`src/static/backend.ts`). Le code d'IA du serveur y est repris tel quel,
 * sauf `server/aiKeys.ts` (fichiers du disque), remplacé par `src/static/keys.ts` (stockage de la page).
 */
const staticKeys: Plugin = {
  name: 'astra-static-keys',
  enforce: 'pre',
  resolveId(source, importer) {
    if (importer && /[\\/]server[\\/][^\\/]+\.ts$/.test(importer) && source === './aiKeys.ts') return fileURLToPath(new URL('./src/static/keys.ts', import.meta.url));
    return null;
  },
};

/**
 * Politique de contenu de la version statique, en balise `<meta>` (GitHub Pages ne permet pas de
 * choisir les en-têtes ; `frame-ancestors` n'y est pas permis). Comme `server/security.ts`, plus les
 * IA que le navigateur appelle lui-même : Anthropic, OpenAI et Ollama sur l'ordinateur du visiteur.
 */
const STATIC_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://api.anthropic.com https://api.openai.com http://localhost:11434 http://127.0.0.1:11434",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export default defineConfig(({ mode }) => {
  const isStatic = mode === 'static';
  return {
    // Adresses relatives : le site marche à la racine d'un domaine comme dans un sous-dossier (GitHub Pages).
    base: isStatic ? './' : '/',
    define: { __APP_BUILD__: JSON.stringify(build), __STATIC__: JSON.stringify(isStatic) },
    build: isStatic ? { outDir: 'build/pages', emptyOutDir: true } : undefined,
    plugins: [
      ...(isStatic ? [staticKeys] : []),
      {
        name: 'astra-version',
        apply: 'build',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build }) });
        },
      },
      ...(isStatic
        ? [
            {
              name: 'astra-static-csp',
              apply: 'build',
              transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: STATIC_CSP }, injectTo: 'head-prepend' }],
            } satisfies Plugin,
          ]
        : []),
    ],
    server: {
      host: true, // accessible depuis le téléphone sur le réseau local
      // Version statique : aucun serveur derrière.
      proxy: isStatic ? undefined : { '/api': 'http://localhost:5174' },
    },
  };
});
