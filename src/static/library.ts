import type { LibraryItem } from '../../shared/registry.ts';

/**
 * Version statique : la bibliothèque est rangée dans le navigateur (IndexedDB), sur l'appareil de
 * l'utilisateur. Une fiche par objet, avec sa vignette (adresse `data:` du PNG) ; clé `type/id`.
 * Rien ne quitte l'appareil : pour passer d'un appareil à l'autre, exporter puis importer la fiche.
 */
export interface StoredItem {
  item: LibraryItem;
  thumbnail: string | null;
}

const DB = 'astraviewer';
const STORE = 'library';

let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE);
      store.createIndex('type', 'item.type');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error ?? new Error('IndexedDB indisponible'));
    };
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error ?? req.error);
        tx.onabort = () => reject(tx.error ?? new Error('Transaction annulée'));
      }),
  );
}

const keyOf = (type: string, id: string) => `${type}/${id}`;

export const browserLibrary = {
  list: (type: string) => run<StoredItem[]>('readonly', (s) => s.index('type').getAll(type) as IDBRequest<StoredItem[]>),
  get: (type: string, id: string) => run<StoredItem | undefined>('readonly', (s) => s.get(keyOf(type, id)) as IDBRequest<StoredItem | undefined>),
  put: (entry: StoredItem) => run('readwrite', (s) => s.put(entry, keyOf(entry.item.type, entry.item.id))),
  remove: (type: string, id: string) => run('readwrite', (s) => s.delete(keyOf(type, id))),
};
