import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LibraryItem } from '../shared/registry.ts';

/**
 * Stockage des objets enregistrés, cloisonné par utilisateur.
 * Aujourd'hui : fichiers locaux. Pour le service en ligne : une implémentation base de
 * données + stockage d'objets (vignettes) avec la même interface.
 */
export interface LibraryStore {
  list(user: string, type: string): Promise<{ item: LibraryItem; hasThumbnail: boolean }[]>;
  get(user: string, type: string, id: string): Promise<LibraryItem | null>;
  put(user: string, item: LibraryItem, thumbnail?: Buffer): Promise<void>;
  remove(user: string, type: string, id: string): Promise<void>;
  thumbnail(user: string, type: string, id: string): Promise<Buffer | null>;
}

/** Utilisateur unique tant qu'il n'y a pas de comptes. */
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
}
