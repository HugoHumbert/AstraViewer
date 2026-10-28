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
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as sea from 'node:sea';
import { fr } from '../src/i18n/fr.ts';
import { en } from '../src/i18n/en.ts';

declare const __ASTRA_VERSION__: string | undefined;
declare const __ASTRA_CONTENT__: string | undefined;
const VERSION = typeof __ASTRA_VERSION__ === 'string' ? __ASTRA_VERSION__ : 'dev';
const CONTENT = typeof __ASTRA_CONTENT__ === 'string' ? __ASTRA_CONTENT__ : 'dev';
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
  // À la suite (un second lancement ne doit pas effacer le journal de l'instance en cours), repris au-delà de 1 Mo.
  const line = `\nAstraViewer ${VERSION} (${CONTENT}), ${new Date().toISOString()}\n`;
  if (existsSync(log) && statSync(log).size < 1e6) appendFileSync(log, line);
  else writeFileSync(log, line);
  const write = (args: unknown[]) => appendFileSync(log, args.map(String).join(' ') + '\n');
  console.log = (...a) => write(a);
  console.error = (...a) => write(a);
}

/**
 * Interface et icône embarquées : extraites une fois par contenu dans le cache local. Le dossier
 * porte l'empreinte des fichiers (`__ASTRA_CONTENT__`) : avec la seule version, une recompilation
 * gardait l'interface extraite au premier lancement (ancien favicon, réglages absents).
 */
const extractDir = () => join(cache, `app-${VERSION}-${CONTENT}`);
function extractAssets(): { dist: string; icon: string } {
  const dir = extractDir();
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

/** Retire les interfaces extraites par d'autres versions (une fois le serveur lancé : aucune autre instance ne les sert). */
function removeOldExtractions() {
  for (const name of readdirSync(cache)) {
    if (!name.startsWith('app-') || join(cache, name) === extractDir()) continue;
    try {
      rmSync(join(cache, name), { recursive: true, force: true });
    } catch (e) {
      console.error(`Ancienne interface non supprimée (${name}) : ${(e as Error).message}`);
    }
  }
}

/** Identifiant de cette compilation : une instance d'une autre compilation est remplacée. */
const BUILD = `${VERSION}-${CONTENT}`;
/**
 * Routes propres à l'application de bureau. L'en-tête `x-astra-desktop` est exigé pour l'arrêt :
 * une page d'un autre site ne peut pas l'envoyer sans autorisation CORS (que l'on ne donne pas).
 */
const DESKTOP = '/__astra/desktop';

/** Compilation d'une instance d'AstraViewer sur ce port (`old` : version d'avant ces routes) ; null si aucune. */
async function instanceAt(port: number): Promise<string | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${DESKTOP}`, { signal: AbortSignal.timeout(800) });
    if (res.ok) return ((await res.json()) as { build: string }).build;
  } catch {
    return null;
  }
  return (await astraAt(port)) ? 'old' : null;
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

  // Déjà lancé : on rouvre la page et on s'arrête. Une autre compilation (mise à jour) est
  // arrêtée et remplacée, sinon on rouvrirait l'ancienne interface.
  for (let p = FIRST_PORT; p < FIRST_PORT + PORTS; p++) {
    const build = await instanceAt(p);
    if (!build) continue;
    if (build === BUILD || build === 'old') {
      if (build === 'old') console.log(`Ancienne version sur le port ${p} : à quitter depuis son icône pour passer à celle-ci`);
      openBrowser(`http://localhost:${p}`);
      return;
    }
    console.log(`Compilation ${build} sur le port ${p} : arrêtée pour passer à ${BUILD}`);
    await fetch(`http://127.0.0.1:${p}${DESKTOP}/quit`, { method: 'POST', headers: { 'x-astra-desktop': '1' } }).catch(() => {});
    for (let i = 0; i < 50 && (await instanceAt(p)); i++) await new Promise((r) => setTimeout(r, 100));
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
  const app = createApp(store, { libraryFolder });
  const server = createServer((req, res) => {
    if (req.url === DESKTOP && req.method === 'GET') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ build: BUILD }));
    }
    if (req.url === `${DESKTOP}/quit` && req.method === 'POST' && req.headers['x-astra-desktop'] === '1') {
      res.end('{}');
      return setTimeout(quit, 50);
    }
    app(req, res);
  });
  let port = FIRST_PORT;
  while (!(await listen(server, port))) {
    if (++port >= FIRST_PORT + PORTS) throw new Error(`Aucun port libre entre ${FIRST_PORT} et ${FIRST_PORT + PORTS - 1}`);
  }
  const url = `http://localhost:${port}`;
  console.log(`AstraViewer ${VERSION} sur ${url} (données : ${home}, bibliothèque : ${store.root})`);
  openBrowser(url);
  if (packaged) removeOldExtractions();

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
