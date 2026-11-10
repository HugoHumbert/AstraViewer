import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LibraryItem } from '../shared/registry.ts';

/**
 * Stockage des objets enregistrés, cloisonné par utilisateur.
 * Application locale et démo : fichiers (`FileStore`). Service en ligne : base de données et
 * stockage d'objets de Supabase (`SupabaseStore`).
 */
export interface LibraryStore {
  /**
   * `thumbUrl` : adresse directe de la vignette (stockage en ligne) ; sinon, l'API la sert.
   * `thumbnails` faux : seulement les noms (catalogue d'une vue), sans préparer les vignettes.
   */
  list(user: string, type: string, thumbnails?: boolean): Promise<{ item: LibrarySummary; hasThumbnail: boolean; thumbUrl?: string }[]>;
  /** Nombre de créations de l'utilisateur, tous types confondus. */
  count(user: string, types: string[]): Promise<number>;
  get(user: string, type: string, id: string): Promise<LibraryItem | null>;
  put(user: string, item: LibraryItem, thumbnail?: Buffer): Promise<void>;
  remove(user: string, type: string, id: string): Promise<void>;
  thumbnail(user: string, type: string, id: string): Promise<Buffer | null>;
  /** Efface toutes les créations de l'utilisateur et leurs vignettes (suppression du compte). */
  removeAll(user: string, types: string[]): Promise<void>;
}

/** Objet d'une liste : sans ses paramètres (seule la fiche ouverte les lit). */
export type LibrarySummary = Omit<LibraryItem, 'params'>;

/** Utilisateur de l'application locale (sans comptes). */
export const LOCAL_USER = 'local';

const SAFE = /^[a-z0-9][a-z0-9-]{0,79}$/;

/**
 * Fichiers JSON + PNG. L'utilisateur local garde l'organisation historique
 * (`<racine>/<type>/`), les autres sont rangés sous `<racine>/users/<utilisateur>/<type>/`.
 */
export class FileStore implements LibraryStore {
  /** Dossier de la bibliothèque (modifiable par `LibraryFolder`). */
  constructor(public root: string) {}

  private dir(user: string, type: string) {
    // Les identifiants arrivent déjà validés par l'API ; on revérifie car ils deviennent des chemins.
    if (!SAFE.test(user) || !SAFE.test(type)) throw new Error('Chemin de stockage invalide');
    return user === LOCAL_USER ? join(this.root, type) : join(this.root, 'users', user, type);
  }

  async list(user: string, type: string) {
    const dir = this.dir(user, type);
    if (!existsSync(dir)) return [];
    const out: { item: LibraryItem; hasThumbnail: boolean }[] = [];
    for (const f of await readdir(dir)) {
      if (!f.endsWith('.json')) continue;
      const item = JSON.parse(await readFile(join(dir, f), 'utf8')) as LibraryItem;
      out.push({ item, hasThumbnail: existsSync(join(dir, `${item.id}.png`)) });
    }
    return out;
  }

  async count(user: string, types: string[]) {
    let n = 0;
    for (const type of types) n += (await this.list(user, type)).length;
    return n;
  }

  async get(user: string, type: string, id: string) {
    const file = join(this.dir(user, type), `${id}.json`);
    return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as LibraryItem) : null;
  }

  async put(user: string, item: LibraryItem, thumbnail?: Buffer) {
    const dir = this.dir(user, item.type);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${item.id}.json`), JSON.stringify(item, null, 2));
    if (thumbnail) await writeFile(join(dir, `${item.id}.png`), thumbnail);
  }

  async remove(user: string, type: string, id: string) {
    const dir = this.dir(user, type);
    await rm(join(dir, `${id}.json`), { force: true });
    await rm(join(dir, `${id}.png`), { force: true });
  }

  async thumbnail(user: string, type: string, id: string) {
    const file = join(this.dir(user, type), `${id}.png`);
    return existsSync(file) ? readFile(file) : null;
  }

  async removeAll(user: string, types: string[]) {
    for (const type of types) {
      const dir = this.dir(user, type);
      for (const f of existsSync(dir) ? await readdir(dir) : []) if (/\.(json|png)$/.test(f)) await rm(join(dir, f), { force: true });
    }
  }
}
