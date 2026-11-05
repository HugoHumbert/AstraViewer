/**
 * Serveur du service en ligne en un seul fichier (`build/server/index.mjs`, dépendances comprises) pour
 * l'image Docker : `node build/server/index.mjs --service`, l'interface compilée dans `build/dist/` à côté
 * (le serveur la cherche dans `../dist`). `npm run build:server` (compile aussi l'interface).
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'build');

console.log('1/2 Interface');
execSync('npx vite build', { cwd: ROOT, stdio: 'inherit' });

console.log('2/2 Serveur');
rmSync(join(OUT, 'server'), { recursive: true, force: true });
rmSync(join(OUT, 'dist'), { recursive: true, force: true });
mkdirSync(join(OUT, 'server'), { recursive: true });
await build({
  entryPoints: [join(ROOT, 'server', 'index.ts')],
  outfile: join(OUT, 'server', 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // Certaines dépendances appellent encore `require` : il n'existe pas tel quel dans un module ESM.
  banner: { js: "import { createRequire as __astraRequire } from 'node:module'; const require = __astraRequire(import.meta.url);" },
  logLevel: 'warning',
});
cpSync(join(ROOT, 'dist'), join(OUT, 'dist'), { recursive: true });
console.log('build/server/index.mjs et build/dist/ prêts');
