import type { SupabaseClient } from '@supabase/supabase-js';
import type { LibraryItem } from '../shared/registry.ts';
import type { LibraryStore, LibrarySummary } from './store.ts';
import { checked as check, serverClient } from './supabase.ts';

/** Espace de stockage privé des vignettes (`supabase/migrations/`). */
const BUCKET = 'thumbnails';
/** Durée des liens signés vers les vignettes : la bibliothèque se relit bien avant. */
const THUMB_LINK_SECONDS = 3600;

interface Row {
  type: string;
  id: string;
  name: string;
  version: number;
  params?: Record<string, unknown>;
  has_thumbnail: boolean;
  created_at: string;
  updated_at: string;
}

const SUMMARY = 'type, id, name, version, has_thumbnail, created_at, updated_at';

const summary = (r: Row): LibrarySummary => ({
  id: r.id,
  type: r.type,
  name: r.name,
  version: r.version,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
});

/**
 * Bibliothèque du service en ligne : une ligne de `items` par création, vignettes dans le stockage
 * privé `thumbnails` (`<utilisateur>/<type>/<id>.png`). Le client passe par la clé secrète : seul le
 * serveur atteint la base, et chaque requête est filtrée par utilisateur ici.
 */
export class SupabaseStore implements LibraryStore {
  private db: SupabaseClient;

  constructor(url: string, secretKey: string, options: { fetch?: typeof fetch } = {}) {
    this.db = serverClient(url, secretKey, options);
  }

  private path(user: string, type: string, id: string) {
    return `${user}/${type}/${id}.png`;
  }

  async list(user: string, type: string, thumbnails = true) {
    const rows = check(await this.db.from('items').select(SUMMARY).eq('user_id', user).eq('type', type).order('updated_at', { ascending: false }), 'list') as Row[];
    // Liens signés en une seule requête pour toutes les vignettes de la liste.
    const withThumb = thumbnails ? rows.filter((r) => r.has_thumbnail) : [];
    const links = new Map<string, string>();
    if (withThumb.length) {
      const signed = check(await this.db.storage.from(BUCKET).createSignedUrls(withThumb.map((r) => this.path(user, type, r.id)), THUMB_LINK_SECONDS), 'vignettes');
      for (const s of signed ?? []) if (s.path && s.signedUrl) links.set(s.path, s.signedUrl);
    }
    return rows.map((r) => {
      const thumbUrl = links.get(this.path(user, type, r.id));
      return { item: summary(r), hasThumbnail: !!thumbUrl, thumbUrl };
    });
  }

  async count(user: string) {
    const r = await this.db.from('items').select('id', { count: 'exact', head: true }).eq('user_id', user);
    check(r, 'count');
    return r.count ?? 0;
  }

  async get(user: string, type: string, id: string): Promise<LibraryItem | null> {
    const row = check(await this.db.from('items').select(`${SUMMARY}, params`).eq('user_id', user).eq('type', type).eq('id', id).maybeSingle(), 'get') as Row | null;
    return row ? { ...summary(row), params: row.params ?? {} } : null;
  }

  async put(user: string, item: LibraryItem, thumbnail?: Buffer) {
    // Vignette d'abord : une fiche ne doit jamais annoncer une vignette absente.
    if (thumbnail) {
      check(await this.db.storage.from(BUCKET).upload(this.path(user, item.type, item.id), thumbnail, { contentType: 'image/png', upsert: true }), 'envoi de la vignette');
    }
    const row: Record<string, unknown> = {
      user_id: user,
      type: item.type,
      id: item.id,
      name: item.name,
      version: item.version,
      params: item.params,
      created_at: item.createdAt,
      updated_at: item.updatedAt,
    };
    // Sans nouvelle vignette, on garde l'état actuel (enregistrer sans vignette ne l'efface pas).
    if (thumbnail) row.has_thumbnail = true;
    check(await this.db.from('items').upsert(row, { onConflict: 'user_id,type,id' }), 'put');
  }

  async remove(user: string, type: string, id: string) {
    check(await this.db.from('items').delete().eq('user_id', user).eq('type', type).eq('id', id), 'remove');
    // Une vignette orpheline ne gêne pas : son échec n'empêche pas la suppression.
    const r = await this.db.storage.from(BUCKET).remove([this.path(user, type, id)]);
    if (r.error) console.error(`Supabase (suppression de vignette) : ${r.error.message}`);
  }

  async removeAll(user: string, types: string[]) {
    // Vignettes d'abord (le stockage ne suit pas la base) : leur échec arrête tout, rien ne doit rester.
    for (const type of types) {
      for (;;) {
        const files = check(await this.db.storage.from(BUCKET).list(`${user}/${type}`, { limit: 1000 }), 'liste des vignettes') ?? [];
        if (!files.length) break;
        check(await this.db.storage.from(BUCKET).remove(files.map((f) => `${user}/${type}/${f.name}`)), 'suppression des vignettes');
      }
    }
    check(await this.db.from('items').delete().eq('user_id', user), 'removeAll');
  }

  async thumbnail(user: string, type: string, id: string) {
    const r = await this.db.storage.from(BUCKET).download(this.path(user, type, id));
    return r.data ? Buffer.from(await r.data.arrayBuffer()) : null;
  }
}
