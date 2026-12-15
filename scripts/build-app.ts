/**
 * Application de bureau (Electron).
 *   npm run app            prépare `build/app` et lance l'application (essai) ; `prepare` : préparer seulement (tests)
 *   (`dir` : application empaquetée sans installeur, `release/win-unpacked`)
 *   npm run build:app      installeur Windows : `release/AstraViewer-Setup-<version>.exe` ; sous Linux, paquet
 *                          `.deb` (Ubuntu, Debian, Mint…) et AppImage (toutes distributions), même commande
 *   npm run release        installeur publié sur GitHub (GitHub Actions, voir .github/workflows/release.yml)
 * Étapes : interface (vite build) → processus principal et serveur regroupés en un seul fichier
 * (esbuild) → dossier de l'application `build/app` (sans node_modules : tout est dans `main.cjs`)
 * → electron-builder (installeur NSIS ou paquets Linux, mises à jour par les versions GitHub).
 */
import { execSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build as bundle } from 'esbuild';

const ROOT = join(import.meta.dirname, '..');
const APP = join(ROOT, 'build', 'app');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string; description?: string };
const electronVersion = (JSON.parse(readFileSync(join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8')) as { version: string }).version;
const mode = process.argv[2] ?? 'installer'; // prepare | run | dir | installer | publish

console.log('1/3 Interface');
execSync('npx vite build', { cwd: ROOT, stdio: 'inherit' });

console.log('2/3 Application');
rmSync(APP, { recursive: true, force: true });
mkdirSync(APP, { recursive: true });
await bundle({
  entryPoints: [join(ROOT, 'desktop', 'main.ts')],
  outfile: join(APP, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  // Le processus principal d'Electron est ici un script CommonJS : `import.meta` n'y existe pas.
  define: { 'import.meta.url': '__astraUrl', 'import.meta.dirname': '__dirname' },
  banner: { js: "const __astraUrl = require('node:url').pathToFileURL(__filename).href;" },
  logLevel: 'warning',
});
// Pont avec la page (préchargement en bac à sable : un seul fichier, `electron` seulement).
await bundle({
  entryPoints: [join(ROOT, 'desktop', 'preload.ts')],
  outfile: join(APP, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
  logLevel: 'warning',
});
cpSync(join(ROOT, 'dist'), join(APP, 'dist'), { recursive: true });
cpSync(join(ROOT, 'build', 'icon.ico'), join(APP, 'icon.ico'));
cpSync(join(ROOT, 'build', 'icon.png'), join(APP, 'icon.png'));
writeFileSync(
  join(APP, 'package.json'),
  // `author.email` et `homepage` : exigés par le paquet .deb (mainteneur, page du projet).
  JSON.stringify(
    {
      name: 'astraviewer',
      productName: 'AstraViewer',
      version: pkg.version,
      description: 'AstraViewer',
      author: { name: 'Hugo Humbert', email: 'admin@astraviewer.com' },
      homepage: 'https://astraviewer.com',
      main: 'main.cjs',
    },
    null,
    2,
  ),
);

if (mode === 'prepare') {
  console.log(`build/app prêt (Electron ${electronVersion})`);
} else if (mode === 'run') {
  // Le terminal de VS Code (lui-même Electron) définit ELECTRON_RUN_AS_NODE : Electron démarrerait comme Node.
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const electron = (await import('electron')).default as unknown as string;
  spawn(electron, [APP], { stdio: 'inherit', env }).on('exit', (code) => process.exit(code ?? 0));
} else {
  console.log('3/3 Installeur');
  const { build, Platform } = await import('electron-builder');
  // Paquets construits pour le système où l'on est : Windows (NSIS) ou Linux (.deb + AppImage, machine
  // Ubuntu de GitHub). electron-builder ne sait pas faire un .deb depuis Windows.
  const linux = process.platform === 'linux';
  const targets = linux
    ? Platform.LINUX.createTarget(mode === 'dir' ? 'dir' : ['deb', 'AppImage'])
    : Platform.WINDOWS.createTarget(mode === 'dir' ? 'dir' : 'nsis');
  await build({
    // Projet = `build/app` (sans dépendances) : sinon les node_modules du dépôt partent dans l'application.
    projectDir: APP,
    targets,
    publish: mode === 'publish' ? 'always' : 'never',
    config: {
      appId: 'io.github.hugohumbert.astraviewer',
      productName: 'AstraViewer',
      copyright: 'Hugo Humbert',
      electronVersion,
      npmRebuild: false,
      // Langues de Chromium (menus contextuels, messages) : celles de l'interface seulement.
      electronLanguages: ['fr', 'en-US', 'en-GB'],
      directories: { output: join(ROOT, 'release'), buildResources: join(ROOT, 'build') },
      files: ['**/*'],
      win: { target: 'nsis', icon: join(ROOT, 'build', 'icon.ico') },
      // Linux : `.deb` (double-clic ou `sudo apt install ./fichier.deb` ; installe aussi le profil AppArmor
      // qu'Ubuntu 24.04 exige pour le bac à sable de Chromium) et AppImage (un seul fichier, toutes
      // distributions). Les deux se mettent à jour d'eux-mêmes (electron-updater : latest-linux.yml).
      linux: {
        icon: join(ROOT, 'build', 'icon.png'),
        executableName: 'astraviewer',
        category: 'Graphics',
        synopsis: 'Space scenery generator: planets, stars, black holes, galaxies',
        description: 'Create planets, stars, black holes, galaxies, asteroid fields and skyboxes by prompt or by hand, and export them as images or 3D environments.',
        artifactName: 'AstraViewer-${version}-${arch}.${ext}',
      },
      deb: { artifactName: 'astraviewer_${version}_${arch}.${ext}' },
      nsis: {
        // Installation pour l'utilisateur, sans droits administrateur ; quelques clics.
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        allowToChangeInstallationDirectory: false,
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
        shortcutName: 'AstraViewer',
        runAfterFinish: true,
        deleteAppDataOnUninstall: false,
        installerIcon: join(ROOT, 'build', 'icon.ico'),
        uninstallerIcon: join(ROOT, 'build', 'icon.ico'),
        installerLanguages: ['en_US', 'fr_FR'],
        multiLanguageInstaller: true,
        // Page « Installer aussi l'IA locale (Ollama) ».
        include: join(ROOT, 'desktop', 'installer.nsh'),
        artifactName: 'AstraViewer-Setup-${version}.${ext}',
      },
      // Versions publiées dans un dépôt public à part (les applications installées y lisent leurs mises à jour) : chacun peut télécharger
      // l'installeur et l'application installée peut vérifier ses mises à jour sans jeton.
      // Brouillon créé puis publié par le workflow de publication (voir .github/workflows/release.yml).
      publish: { provider: 'github', owner: 'HugoHumbert', repo: 'AstraViewer-releases', releaseType: 'draft' },
    },
  });
  console.log(`\nrelease/ : AstraViewer ${pkg.version} (Electron ${electronVersion})`);
}
