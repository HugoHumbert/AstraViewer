/**
 * AstraViewer en application de bureau (Electron) : `npm run app` pour l'essayer,
 * `npm run build:app` pour l'installeur.
 * - une fenêtre à part (pas de navigateur), carte graphique puissante demandée ;
 * - le serveur (bibliothèque, IA) tourne dans l'application, joignable depuis cet ordinateur seulement ;
 * - données de l'utilisateur dans `Documents/AstraViewer` (bibliothèque déplaçable depuis l'interface, clés, `.env`) ;
 * - une seule instance : relancer l'application ramène sa fenêtre ;
 * - mises à jour depuis les versions publiées sur GitHub, installées à la fermeture.
 */
import { app, BrowserWindow, dialog, Menu, Notification, shell } from 'electron';
import { appendFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { fr } from '../src/i18n/fr.ts';
import { en } from '../src/i18n/en.ts';

const FIRST_PORT = Number(process.env.PORT ?? 5180);
const PORTS = 10;

// Essais : données d'Electron à part. Le verrou « une seule instance » en dépend : sans cela, un
// test s'arrêtait aussitôt si l'application installée était ouverte.
if (process.env.ASTRA_USER_DATA) app.setPath('userData', process.env.ASTRA_USER_DATA);

// Portables à deux cartes graphiques : la puissante, pas celle intégrée au processeur.
app.commandLine.appendSwitch('force_high_performance_gpu');

const home = process.env.ASTRA_HOME ?? join(app.getPath('documents'), 'AstraViewer');
const texts = () => (app.getPreferredSystemLanguages()[0]?.toLowerCase().startsWith('fr') ? fr : en);

/** Journal (pas de console pour une application installée). */
function redirectLogs() {
  const dir = app.getPath('logs');
  mkdirSync(dir, { recursive: true });
  const log = join(dir, 'astraviewer.log');
  const line = `\nAstraViewer ${app.getVersion()}, ${new Date().toISOString()}\n`;
  // À la suite, repris au-delà de 1 Mo.
  if (existsSync(log) && statSync(log).size < 1e6) appendFileSync(log, line);
  else writeFileSync(log, line);
  const write = (args: unknown[]) => appendFileSync(log, args.map(String).join(' ') + '\n');
  console.log = (...a) => write(a);
  console.error = (...a) => write(a);
}

function listen(server: Server, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => resolve(true));
  });
}

let win: BrowserWindow | null = null;

/** Fenêtre de l'application. Les liens vers d'autres sites s'ouvrent dans le navigateur. */
function createWindow(url: string) {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 560,
    show: false,
    backgroundColor: '#05070d',
    title: 'AstraViewer',
    icon: join(app.getAppPath(), 'icon.ico'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const external = (target: string) => !target.startsWith(url);
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, target) => {
    if (!external(target)) return;
    e.preventDefault();
    if (/^https?:/.test(target)) shell.openExternal(target);
  });
  win.once('ready-to-show', () => {
    win!.maximize();
    win!.show();
  });
  // Modifications non enregistrées : la page refuse de se fermer (`beforeunload`). Un navigateur
  // demande alors confirmation ; Electron, lui, annule la fermeture sans rien dire. On pose la
  // question, dans la langue choisie dans l'interface.
  win.webContents.on('will-prevent-unload', async () => {
    const lang = await win!.webContents.executeJavaScript('document.documentElement.lang').catch(() => '');
    const t = String(lang).startsWith('fr') ? fr : lang ? en : texts();
    const { response } = await dialog.showMessageBox(win!, {
      type: 'warning',
      title: 'AstraViewer',
      message: t['app.unsavedTitle'],
      detail: t['app.unsavedDetail'],
      buttons: [t['app.quitAnyway'], t['app.stay']],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    // `destroy` ferme sans repasser par `beforeunload`.
    if (response === 0) win?.destroy();
  });
  win.webContents.on('render-process-gone', (_e, d) => console.error(`Page arrêtée : ${d.reason}`));
  win.on('closed', () => (win = null));
  win.loadURL(url);
}

/** Mises à jour : téléchargées en arrière-plan, installées à la fermeture. */
async function checkUpdates() {
  if (!app.isPackaged || process.env.ASTRA_NO_UPDATE) return;
  const { autoUpdater } = (await import('electron-updater')).default;
  // Première ligne seulement : une erreur contient toute la réponse de GitHub (en-têtes compris).
  const first = (m: unknown) => String(m instanceof Error ? m.message : m).split('\n')[0];
  autoUpdater.logger = { info: (m) => console.log(first(m)), warn: (m) => console.log(first(m)), error: (m) => console.error(first(m)), debug: () => {} };
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    new Notification({ title: 'AstraViewer', body: texts()['app.updateReady'].replace('{version}', info.version) }).show();
  });
  autoUpdater.checkForUpdates().catch((e: Error) => console.error(`Mise à jour impossible à vérifier : ${e.message}`));
}

async function main() {
  if (app.isPackaged) redirectLogs();
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  Menu.setApplicationMenu(null);
  await app.whenReady();

  // Emplacements à fixer avant de charger le serveur (ses modules les lisent au chargement).
  process.env.ASTRA_LIBRARY ??= join(home, 'library');
  process.env.ASTRA_KEYS_FILE ??= join(home, '.astra', 'keys.json');
  process.env.ASTRA_ENV_FILE ??= join(home, '.env');
  process.env.ASTRA_DIST = join(app.getAppPath(), 'dist');
  mkdirSync(process.env.ASTRA_LIBRARY, { recursive: true });
  await import('../server/env.ts');
  const { createApp } = await import('../server/app.ts');
  const { FileStore } = await import('../server/store.ts');
  const { LibraryFolder, libraryRoot } = await import('../server/libraryFolder.ts');
  const { specs } = await import('../shared/registry.ts');

  // Bibliothèque : le dossier choisi dans l'interface, sinon `Documents/AstraViewer/library`.
  const settings = process.env.ASTRA_SETTINGS_FILE ?? join(home, '.astra', 'settings.json');
  const store = new FileStore(libraryRoot(settings, process.env.ASTRA_LIBRARY));
  // Choix du dossier : la boîte native, attachée à la fenêtre.
  const picker = async (start: string, title: string) => {
    const options = { title, defaultPath: start, properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled ? null : (r.filePaths[0] ?? null);
  };
  const libraryFolder = new LibraryFolder(store, settings, process.env.ASTRA_LIBRARY, Object.keys(specs), picker);
  const server = createServer(createApp(store, { libraryFolder }));
  // Toujours le même port si possible : les préférences de l'interface (langue, qualité…) dépendent de l'adresse.
  let port = FIRST_PORT;
  while (!(await listen(server, port))) {
    if (++port >= FIRST_PORT + PORTS) throw new Error(`Aucun port libre entre ${FIRST_PORT} et ${FIRST_PORT + PORTS - 1}`);
  }
  const url = `http://127.0.0.1:${port}/`;
  console.log(`AstraViewer ${app.getVersion()} sur ${url} (données : ${home}, bibliothèque : ${store.root})`);

  createWindow(url);
  app.on('window-all-closed', () => {
    server.close();
    app.quit();
  });
  checkUpdates();
}

main().catch((e) => {
  console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
  dialog.showErrorBox('AstraViewer', e instanceof Error ? e.message : String(e));
  app.exit(1);
});
