import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LibraryFolder, libraryRoot, psQuote } from '../server/libraryFolder.ts';
import { FileStore, LOCAL_USER } from '../server/store.ts';
import { createApp } from '../server/app.ts';
import { DemoInvites } from '../server/demo.ts';
import { shortPath } from '../src/ui/libraryFolder.ts';

const TYPES = ['planet', 'star', 'skybox'];
const item = (type: string, id: string) => ({ id, type, name: id, version: 1, params: {}, createdAt: '', updatedAt: '' });

describe('dossier de la bibliothèque', () => {
  let dir: string;
  let oldDir: string;
  let newDir: string;
  let settings: string;
  let store: FileStore;
  let folder: LibraryFolder;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'astra-folder-'));
    oldDir = join(dir, 'ancien');
    newDir = join(dir, 'nouveau');
    settings = join(dir, '.astra', 'settings.json');
    store = new FileStore(oldDir);
    folder = new LibraryFolder(store, settings, oldDir, TYPES);
    await store.put(LOCAL_USER, item('planet', 'terre'), Buffer.from('png'));
    await store.put(LOCAL_USER, item('star', 'soleil'));
    await store.put('g-invite01', item('planet', 'mars'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('compte les créations et sait si le dossier est celui par défaut', async () => {
    expect(await folder.info()).toMatchObject({ path: oldDir, isDefault: true, objects: 2 });
  });

  it('déplace les créations (et seulement elles) dans le nouveau dossier', async () => {
    // Un fichier étranger à la bibliothèque (le dossier choisi peut être « Documents ») ne bouge pas.
    await writeFile(join(oldDir, 'notes.txt'), 'à moi');
    await writeFile(join(oldDir, 'planet', 'lisez-moi.txt'), 'à moi aussi');
    const r = await folder.change(newDir, true);
    expect(r).toEqual({ moved: 3, kept: 0 });
    expect(store.root).toBe(newDir);
    expect((await store.list(LOCAL_USER, 'planet')).map((x) => x.item.id)).toEqual(['terre']);
    expect(await store.thumbnail(LOCAL_USER, 'planet', 'terre')).not.toBeNull();
    expect(await store.get('g-invite01', 'planet', 'mars')).not.toBeNull();
    expect(existsSync(join(oldDir, 'notes.txt'))).toBe(true);
    expect(existsSync(join(oldDir, 'planet', 'lisez-moi.txt'))).toBe(true);
    expect(existsSync(join(oldDir, 'star'))).toBe(false); // dossier vidé, retiré
    // Choix gardé pour le prochain démarrage.
    expect(libraryRoot(settings, oldDir)).toBe(newDir);
  });

  it('sans déplacement, les créations restent et le nouveau dossier montre les siennes', async () => {
    const other = new FileStore(newDir);
    await other.put(LOCAL_USER, item('skybox', 'nebuleuse'));
    expect(await folder.change(newDir, false)).toEqual({ moved: 0, kept: 0 });
    expect((await folder.info()).objects).toBe(1);
    expect(existsSync(join(oldDir, 'planet', 'terre.json'))).toBe(true);
  });

  it("n'écrase jamais une création déjà présente à l'arrivée", async () => {
    await new FileStore(newDir).put(LOCAL_USER, { ...item('planet', 'terre'), name: 'autre' });
    expect(await folder.change(newDir, true)).toEqual({ moved: 2, kept: 1 });
    expect((await store.get(LOCAL_USER, 'planet', 'terre'))?.name).toBe('autre');
    expect(existsSync(join(oldDir, 'planet', 'terre.json'))).toBe(true);
  });

  it('revient au dossier par défaut et oublie le choix', async () => {
    await folder.change(newDir, true);
    await folder.change(null, true);
    expect(store.root).toBe(oldDir);
    expect((await folder.info()).objects).toBe(2);
    expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual({});
  });

  it('refuse un chemin relatif ou un dossier dans l’ancien', async () => {
    await expect(folder.change('relatif/dossier', true)).rejects.toMatchObject({ code: 'folderInvalid' });
    await expect(folder.change(join(oldDir, 'sous'), true)).rejects.toMatchObject({ code: 'folderNested' });
    expect(store.root).toBe(oldDir);
  });

  it('API : changement de dossier, refusé en démo ou sans réglage', async () => {
    const serve = async (app: ReturnType<typeof createApp>) => {
      const server: Server = await new Promise((r) => {
        const s = app.listen(0, '127.0.0.1', () => r(s));
      });
      return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
    };
    const local = await serve(createApp(store, { libraryFolder: folder }));
    try {
      expect(await (await fetch(`${local.url}/api/settings/library`)).json()).toMatchObject({ objects: 2, isDefault: true });
      const res = await fetch(`${local.url}/api/settings/library`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: newDir, move: true }),
      });
      expect(await res.json()).toMatchObject({ moved: 3, folder: { path: newDir, isDefault: false } });
      const bad = await fetch(`${local.url}/api/settings/library`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: 42 }) });
      expect(bad.status).toBe(400);
    } finally {
      local.close();
    }
    const plain = await serve(createApp(store));
    const demo = await serve(createApp(store, { libraryFolder: folder, demo: new DemoInvites(join(dir, 'demo')) }));
    try {
      expect((await fetch(`${plain.url}/api/settings/library`)).status).toBe(403);
      // En démo : 401 sans invitation, 403 pour un invité.
      expect([401, 403]).toContain((await fetch(`${demo.url}/api/settings/library`)).status);
    } finally {
      plain.close();
      demo.close();
    }
  });

  it('PowerShell : échappe les apostrophes droites et typographiques', () => {
    expect(psQuote("l'ami")).toBe("'l''ami'");
    // PowerShell prend aussi ’ pour une fin de chaîne (bogue vu avec « l’icône »).
    expect(psQuote('d’AstraViewer')).toBe("'d’’AstraViewer'");
    expect(psQuote('‘a’')).toBe("'‘‘a’’'");
  });

  it('boîte du dossier : celle fournie par l’application de bureau, sinon aucune hors Windows', async () => {
    const asked: string[] = [];
    const custom = new LibraryFolder(store, settings, oldDir, TYPES, async (start, title) => (asked.push(start, title), newDir));
    expect((await custom.info()).canPick).toBe(true);
    expect(await custom.pick('Dossier')).toBe(newDir);
    expect(asked).toEqual([oldDir, 'Dossier']);
    expect((await new LibraryFolder(store, settings, oldDir, TYPES, null).info()).canPick).toBe(false);
  });

  it('raccourcit le chemin affiché', () => {
    expect(shortPath('C:\\Users\\hugo\\Documents\\AstraViewer\\library')).toBe('…\\AstraViewer\\library');
    expect(shortPath('/home/hugo/astra/library')).toBe('…/astra/library');
    expect(shortPath('D:\\Astra')).toBe('D:\\Astra');
  });
});
