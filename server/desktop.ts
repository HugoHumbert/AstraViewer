/**
 * AstraViewer en application de bureau (l'exécutable construit par `npm run build:exe`) :
 * - données de l'utilisateur dans `Documents/AstraViewer` (bibliothèque, déplaçable depuis l'interface ; clés, `.env`) ;
 * - interface embarquée dans l'exécutable, extraite une fois par version ;
 * - une seule instance : relancer l'exécutable rouvre simplement la page ;
 * - serveur joignable depuis cet ordinateur seulement ;
 * - icône dans la zone de notification (Ouvrir, Quitter).
 * Se lance aussi sans exécutable, pour essayer : `npx tsx server/desktop.ts` (après `vite build`).
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as sea from 'node:sea';
import { fr } from '../src/i18n/fr.ts';
import { en } from '../src/i18n/en.ts';

declare const __ASTRA_VERSION__: string | undefined;
const VERSION = typeof __ASTRA_VERSION__ === 'string' ? __ASTRA_VERSION__ : 'dev';
const FIRST_PORT = Number(process.env.PORT ?? 5180);
const PORTS = 10;

const packaged = sea.isSea();
const home = process.env.ASTRA_HOME ?? join(homedir(), 'Documents', 'AstraViewer');
const cache = join(process.env.LOCALAPPDATA ?? tmpdir(), 'AstraViewer');

/** Textes de l'icône dans chaque langue de l'interface : le script prend celle de Windows. */
const trayTexts = Object.fromEntries(
  Object.entries({ fr, en }).map(([lang, m]) => [lang, { open: m['tray.open'], quit: m['tray.quit'], running: m['tray.running'] }]),
);

/** Sans console (exécutable fenêtré), les messages vont dans un journal. */
function redirectLogs() {
  mkdirSync(cache, { recursive: true });
  const log = join(cache, 'astraviewer.log');
  writeFileSync(log, `AstraViewer ${VERSION}, ${new Date().toISOString()}\n`);
  const write = (args: unknown[]) => appendFileSync(log, args.map(String).join(' ') + '\n');
  console.log = (...a) => write(a);
  console.error = (...a) => write(a);
}

/** Interface et icône embarquées : extraites une fois par version dans le cache local. */
function extractAssets(): { dist: string; icon: string } {
  const dir = join(cache, `app-${VERSION}`);
  const manifest = JSON.parse(sea.getAsset('manifest.json', 'utf8')) as string[];
  if (!existsSync(join(dir, 'complete'))) {
    for (const rel of manifest) {
      const out = join(dir, rel);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, new Uint8Array(sea.getAsset(rel)));
    }
    writeFileSync(join(dir, 'complete'), VERSION);
  }
  return { dist: join(dir, 'dist'), icon: join(dir, 'icon.ico') };
}

/** Une instance d'AstraViewer répond-elle déjà sur ce port ? */
async function astraAt(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/session`, { signal: AbortSignal.timeout(800) });
    const body = (await res.json()) as { demo?: unknown };
    return res.ok && body.demo === false;
  } catch {
    return false;
  }
}

function listen(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => resolve(true));
  });
}

function openBrowser(url: string) {
  if (process.env.ASTRA_NO_BROWSER) return;
  const [cmd, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

async function main() {
  if (packaged) redirectLogs();
  // Emplacements à fixer avant de charger le serveur (ses modules les lisent au chargement).
  process.env.ASTRA_LIBRARY ??= join(home, 'library');
  process.env.ASTRA_KEYS_FILE ??= join(home, '.astra', 'keys.json');
  process.env.ASTRA_ENV_FILE ??= join(home, '.env');
  mkdirSync(process.env.ASTRA_LIBRARY, { recursive: true });
  const assets = packaged ? extractAssets() : { dist: join(import.meta.dirname, '..', 'dist'), icon: join(import.meta.dirname, '..', 'build', 'icon.ico') };
  process.env.ASTRA_DIST = assets.dist;

  // Déjà lancé : on rouvre la page et on s'arrête.
  for (let p = FIRST_PORT; p < FIRST_PORT + PORTS; p++) {
    if (await astraAt(p)) {
      openBrowser(`http://localhost:${p}`);
      return;
    }
  }

  await import('./env.ts');
  const { createApp } = await import('./app.ts');
  const { FileStore } = await import('./store.ts');
  const { startTray } = await import('./tray.ts');
  const { LibraryFolder, libraryRoot } = await import('./libraryFolder.ts');
  const { specs } = await import('../shared/registry.ts');
  // Bibliothèque : le dossier choisi dans l'interface, sinon `Documents/AstraViewer/library`.
  const settings = process.env.ASTRA_SETTINGS_FILE ?? join(home, '.astra', 'settings.json');
  const store = new FileStore(libraryRoot(settings, process.env.ASTRA_LIBRARY));
  const libraryFolder = new LibraryFolder(store, settings, process.env.ASTRA_LIBRARY, Object.keys(specs));
  const server = createServer(createApp(store, { libraryFolder }));
  let port = FIRST_PORT;
  while (!(await listen(server, port))) {
    if (++port >= FIRST_PORT + PORTS) throw new Error(`Aucun port libre entre ${FIRST_PORT} et ${FIRST_PORT + PORTS - 1}`);
  }
  const url = `http://localhost:${port}`;
  console.log(`AstraViewer ${VERSION} sur ${url} (données : ${home}, bibliothèque : ${store.root})`);
  openBrowser(url);

  const quit = () => {
    console.log('Arrêt demandé');
    server.close();
    process.exit(0);
  };
  startTray(assets.icon, trayTexts, {
    ready: () => console.log('Icône de notification affichée'),
    open: () => openBrowser(url),
    quit,
  });
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
  process.exit(1);
});
