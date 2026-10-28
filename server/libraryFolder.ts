import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { FileStore } from './store.ts';

/**
 * Chaîne PowerShell entre apostrophes. PowerShell prend aussi les apostrophes typographiques
 * (‘ ’ ‚ ‛) pour des délimiteurs : chacune est doublée, comme l'apostrophe droite.
 */
export const psQuote = (s: string) => `'${s.replace(/['‘’‚‛]/g, (c) => c + c)}'`;
const quote = psQuote;

/** Ouvre une boîte « Choisir un dossier » ; null si l'utilisateur annule. */
export type FolderPicker = (start: string, title: string) => Promise<string | null>;

import type { LibraryFolderInfo } from '../shared/registry.ts';

interface Settings {
  library?: string;
}

const fail = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

function readSettings(file: string): Settings {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Settings) : {};
  } catch {
    return {};
  }
}

/** Dossier à utiliser au démarrage : celui choisi par l'utilisateur, sinon celui par défaut. */
export function libraryRoot(settingsFile: string, defaultDir: string): string {
  return readSettings(settingsFile).library ?? defaultDir;
}

/** Tous les fichiers sous `dir`, en chemins relatifs. */
async function filesUnder(dir: string, base = dir): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await filesUnder(p, base)));
    else if (e.isFile()) out.push(relative(base, p));
  }
  return out;
}

/** Supprime les dossiers vides sous `dir` (pas `dir` lui-même). */
async function pruneEmpty(dir: string) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = join(dir, e.name);
    await pruneEmpty(p);
    if (!(await readdir(p)).length) await rmdir(p);
  }
}

const inside = (child: string, parent: string) => {
  const r = relative(parent, child);
  return r !== '' && !r.startsWith('..') && !isAbsolute(r);
};
const samePath = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * Dossier de la bibliothèque, choisi par l'utilisateur (application locale seulement : ni en
 * démo, ni dans le futur service en ligne). Le choix est gardé dans un petit fichier de réglages
 * (`.astra/settings.json`), qui ne bouge pas avec la bibliothèque.
 */
export class LibraryFolder {
  constructor(
    private store: FileStore,
    private settingsFile: string,
    private defaultDir: string,
    /** Types d'objets (sous-dossiers de la bibliothèque) comptés comme créations. */
    private types: string[],
    /** Boîte native de l'application de bureau ; sinon celle de Windows par PowerShell (`npm run dev`). */
    private picker: FolderPicker | null = process.platform === 'win32' ? pickFolder : null,
  ) {}

  async pick(title: string): Promise<string | null> {
    return this.picker ? this.picker(this.store.root, title) : null;
  }

  async info(): Promise<LibraryFolderInfo> {
    let objects = 0;
    for (const type of this.types) {
      const dir = join(this.store.root, type);
      if (existsSync(dir)) objects += (await readdir(dir)).filter((f) => f.endsWith('.json')).length;
    }
    return { path: this.store.root, isDefault: samePath(resolve(this.store.root), resolve(this.defaultDir)), objects, canPick: !!this.picker };
  }

  /**
   * Fichiers de la bibliothèque sous `root` : fiches et vignettes rangées par type
   * (`<type>/`, `users/<invité>/<type>/`). Rien d'autre : le dossier choisi peut être
   * « Documents », dont le reste ne doit jamais bouger.
   */
  private async libraryFiles(root: string): Promise<string[]> {
    const types = new Set(this.types);
    const ok = (rel: string) => {
      const parts = rel.split(/[\\/]/);
      const objectFile = /\.(json|png)$/.test(rel);
      return objectFile && ((parts.length === 2 && types.has(parts[0])) || (parts.length === 4 && parts[0] === 'users' && types.has(parts[2])));
    };
    const out: string[] = [];
    for (const sub of [...this.types, 'users']) out.push(...(await filesUnder(join(root, sub), root)).filter(ok));
    return out;
  }

  /**
   * Change de dossier. `move` : les créations de l'ancien dossier y sont déplacées (un fichier qui
   * existe déjà à l'arrivée n'est pas écrasé : il reste dans l'ancien dossier). `moved` et `kept`
   * comptent les créations (fiches `.json`). Le nouveau dossier peut déjà contenir une
   * bibliothèque : ses créations apparaissent.
   */
  async change(path: string | null, move: boolean): Promise<{ moved: number; kept: number }> {
    const target = resolve(path ?? this.defaultDir);
    if (!isAbsolute(path ?? this.defaultDir)) throw fail(400, 'folderInvalid', `Chemin non absolu : ${path}`);
    const current = resolve(this.store.root);
    if (samePath(target, current)) return { moved: 0, kept: 0 };
    // L'inverse est permis (passer de `Documents/AstraViewer/library` à `Documents`).
    if (inside(target, current)) throw fail(400, 'folderNested', 'Le nouveau dossier est dans l’ancien');
    try {
      await mkdir(target, { recursive: true });
      const probe = join(target, `.astra-test-${process.pid}`);
      await writeFile(probe, '');
      await unlink(probe);
    } catch (e) {
      throw fail(400, 'folderUnwritable', `Dossier inutilisable : ${(e as Error).message}`);
    }

    let moved = 0;
    let kept = 0;
    if (move) {
      for (const rel of await this.libraryFiles(current)) {
        const from = join(current, rel);
        const to = join(target, rel);
        const isObject = rel.endsWith('.json');
        if (existsSync(to)) {
          if (isObject) kept++;
          continue;
        }
        await mkdir(dirname(to), { recursive: true });
        try {
          await rename(from, to);
        } catch (e) {
          // Autre disque : copie puis suppression.
          if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
          await copyFile(from, to);
          await rm(from);
        }
        if (isObject) moved++;
      }
      for (const sub of [...this.types, 'users']) {
        const dir = join(current, sub);
        if (!existsSync(dir)) continue;
        await pruneEmpty(dir);
        if (!(await readdir(dir)).length) await rmdir(dir);
      }
    }

    this.store.root = target;
    const settings = readSettings(this.settingsFile);
    if (samePath(target, resolve(this.defaultDir))) delete settings.library;
    else settings.library = target;
    mkdirSync(dirname(this.settingsFile), { recursive: true });
    const tmp = `${this.settingsFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(settings, null, 2));
    renameSync(tmp, this.settingsFile);
    return { moved, kept };
  }
}

/**
 * Boîte de dialogue « Choisir un dossier » de Windows, par PowerShell (`npm run dev` dans un
 * navigateur ; l'application de bureau a la sienne). Renvoie le dossier choisi, ou null si on annule.
 */
export function pickFolder(start: string, description: string): Promise<string | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const encoded = Buffer.from(folderPickerScript(start, description), 'utf16le').toString('base64');
  return new Promise((done, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('exit', () => done(out.trim() || null));
  });
}

/** Script PowerShell de la boîte : écrit le dossier choisi (en UTF-8), rien si on annule. */
export function folderPickerScript(start: string, description: string): string {
  // Fenêtre invisible au premier plan comme propriétaire : sinon la boîte peut s'ouvrir derrière le navigateur.
  return `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen'; Width = 1; Height = 1 }
$owner.Show(); $owner.Activate()
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = ${quote(description)}
$d.ShowNewFolderButton = $true
if (Test-Path -LiteralPath ${quote(start)}) { $d.SelectedPath = ${quote(start)} }
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.WriteLine($d.SelectedPath) }
$owner.Dispose()
`;
}
