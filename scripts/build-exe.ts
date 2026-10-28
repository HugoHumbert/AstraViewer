/**
 * Exécutable autonome de Windows : `npm run build:exe` → `release/AstraViewer.exe`.
 * 1. interface compilée (vite build) ;
 * 2. serveur de bureau (`server/desktop.ts`) regroupé en un seul fichier (esbuild) ;
 * 3. application exécutable unique de Node (SEA) : le serveur et ses fichiers (interface, icône)
 *    dans un bloc injecté dans une copie de node.exe (postject) ;
 * 4. icône et nom (rcedit), sous-système « fenêtré » : pas de console noire au lancement.
 */
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { build } from 'esbuild';
import { inject } from 'postject';
import { rcedit } from 'rcedit';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'build', 'exe');
const RELEASE = join(ROOT, 'release');
// `ASTRA_EXE` : construire ailleurs (essais pendant que l'exécutable habituel tourne).
const EXE = process.env.ASTRA_EXE ?? join(RELEASE, 'AstraViewer.exe');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };

if (process.platform !== 'win32') throw new Error('Construction prévue pour Windows (exécutable .exe)');

/**
 * Windows verrouille un exécutable lancé : celui qu'on remplace est arrêté (les créations sont
 * déjà enregistrées sur le disque ; l'onglet du navigateur se reconnectera au nouveau).
 */
function stopRunning(exe: string) {
  const ps = (cmd: string) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8' }).trim();
  const path = exe.replaceAll("'", "''");
  const ids = ps(`Get-Process AstraViewer -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${path}' } | ForEach-Object { $_.Id }`);
  if (!ids) return;
  console.log(`   ${relative(ROOT, exe)} est lancé (processus ${ids.split(/\s+/).join(', ')}) : arrêt pour le remplacer`);
  ps(`Stop-Process -Id ${ids.split(/\s+/).join(',')} -Force; Start-Sleep -Milliseconds 500`);
}

console.log('1/5 Interface');
execSync('npx vite build', { cwd: ROOT, stdio: 'inherit' });

// Fichiers embarqués et leur empreinte : l'exécutable réextrait son interface dès qu'elle change,
// même à numéro de version égal (avant, une recompilation gardait l'interface du premier lancement).
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const assets: Record<string, string> = {};
for (const f of files(join(ROOT, 'dist'))) assets[relative(ROOT, f).replaceAll('\\', '/')] = f;
assets['icon.ico'] = join(ROOT, 'build', 'icon.ico');
const hash = createHash('sha256');
for (const rel of Object.keys(assets).sort()) hash.update(rel).update(readFileSync(assets[rel]));
const contentId = hash.digest('hex').slice(0, 12);

console.log('2/5 Serveur');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
await build({
  entryPoints: [join(ROOT, 'server', 'desktop.ts')],
  outfile: join(OUT, 'server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  // Une application SEA est un script CommonJS : `import.meta` n'y existe pas.
  define: { 'import.meta.url': '__astraUrl', 'import.meta.dirname': '__dirname', __ASTRA_VERSION__: JSON.stringify(version), __ASTRA_CONTENT__: JSON.stringify(contentId) },
  banner: { js: "const __astraUrl = require('node:url').pathToFileURL(__filename).href;" },
  logLevel: 'warning',
});

console.log('3/5 Fichiers embarqués');
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(Object.keys(assets)));
assets['manifest.json'] = join(OUT, 'manifest.json');
writeFileSync(
  join(OUT, 'sea-config.json'),
  JSON.stringify({ main: join(OUT, 'server.cjs'), output: join(OUT, 'sea.blob'), disableExperimentalSEAWarning: true, assets }, null, 2),
);
execFileSync(process.execPath, ['--experimental-sea-config', join(OUT, 'sea-config.json')], { stdio: 'inherit' });

console.log('4/5 Exécutable');
mkdirSync(dirname(EXE), { recursive: true });
stopRunning(EXE);
rmSync(EXE, { force: true });
copyFileSync(process.execPath, EXE);
// Icône et nom d'abord (rcedit réécrit les ressources), puis le bloc de l'application.
await rcedit(EXE, {
  icon: join(ROOT, 'build', 'icon.ico'),
  'file-version': version,
  'product-version': version,
  'version-string': { ProductName: 'AstraViewer', FileDescription: 'AstraViewer', OriginalFilename: 'AstraViewer.exe', InternalName: 'AstraViewer' },
});
await inject(EXE, 'NODE_SEA_BLOB', readFileSync(join(OUT, 'sea.blob')), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });

console.log('5/5 Sous-système fenêtré');
// En-tête PE : champ « Subsystem » (2 = fenêtre, 3 = console) à 68 octets du début de l'en-tête optionnel.
const exe = readFileSync(EXE);
const pe = exe.readUInt32LE(0x3c);
if (exe.readUInt32LE(pe) !== 0x4550) throw new Error('En-tête PE introuvable');
exe.writeUInt16LE(2, pe + 24 + 68);
writeFileSync(EXE, exe);

console.log(`\n${relative(ROOT, EXE)} : ${(statSync(EXE).size / 1e6).toFixed(0)} Mo (version ${version}, contenu ${contentId})`);
