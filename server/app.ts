import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitize } from '../shared/spec.ts';
import { specs, type ComposeRequest, type GenerateRequest, type LibraryEntry, type LibraryItem } from '../shared/registry.ts';
import { generate, llmStatus, ollamaPull, RECOMMENDED_MODEL } from './llm.ts';
import { composeView, type Catalog } from './compose.ts';
import { VIEW_ELEMENT_TYPES } from '../shared/view.ts';
import { LOCAL_USER, type LibraryStore } from './store.ts';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

function checkType(type: string) {
  if (!specs[type]) throw Object.assign(new Error(`Type inconnu : ${type}`), { status: 404 });
}
function checkId(id: string) {
  if (!ID.test(id)) throw Object.assign(new Error(`Identifiant invalide : ${id}`), { status: 400 });
}

export interface AppOptions {
  /**
   * Identifie l'utilisateur d'une requête. Sans comptes : toujours l'utilisateur local.
   * Avec les comptes, ce sera la session authentifiée (et une erreur 401 si absente).
   */
  userOf?: (req: express.Request) => string;
}

export function createApp(store: LibraryStore, options: AppOptions = {}) {
  const userOf = options.userOf ?? (() => LOCAL_USER);
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // Les erreurs des routes async remontent au gestionnaire d'erreurs (Express 5).
  app.get('/api/llm/status', async (_req, res) => {
    res.json(await llmStatus());
  });

  // Installation du modèle recommandé (et de lui seul : pas de téléchargement arbitraire).
  // Réponse en NDJSON : une ligne de progression par étape, une ligne `error` en cas d'échec.
  app.post('/api/llm/pull', async (_req, res) => {
    res.setHeader('content-type', 'application/x-ndjson');
    try {
      for await (const p of ollamaPull(RECOMMENDED_MODEL.model)) {
        res.write(JSON.stringify(p) + '\n');
        if (p.error) break;
      }
    } catch (e) {
      res.write(JSON.stringify({ status: 'error', error: (e as Error).message }) + '\n');
    }
    res.end();
  });

  app.post('/api/llm/generate', async (req, res) => {
    const body = req.body as GenerateRequest;
    checkType(body.type);
    if (!body.prompt?.trim()) throw Object.assign(new Error('Prompt vide'), { status: 400 });
    res.json(await generate(specs[body.type], body));
  });

  app.post('/api/llm/compose', async (req, res) => {
    const body = req.body as ComposeRequest;
    if (!body.prompt?.trim()) throw Object.assign(new Error('Prompt vide'), { status: 400 });
    const user = userOf(req);
    // Catalogue de la bibliothèque de l'utilisateur (50 objets récents par type au plus).
    const catalog: Catalog = {};
    for (const type of [...VIEW_ELEMENT_TYPES, 'skybox']) {
      const items = await store.list(user, type);
      items.sort((x, y) => y.item.updatedAt.localeCompare(x.item.updatedAt));
      catalog[type] = items.slice(0, 50).map(({ item }) => ({ id: item.id, name: item.name }));
    }
    const load = async (type: string, id: string) => {
      const item = await store.get(user, type, id);
      return item ? { name: item.name, params: sanitize(specs[type], item.params), updatedAt: item.updatedAt } : null;
    };
    res.json(await composeView(body, catalog, load));
  });

  app.get('/api/library/:type', async (req, res) => {
    const { type } = req.params;
    checkType(type);
    const entries: LibraryEntry[] = (await store.list(userOf(req), type)).map(({ item, hasThumbnail }) => ({
      id: item.id,
      type,
      name: item.name,
      updatedAt: item.updatedAt,
      thumb: hasThumbnail ? `/api/library/${type}/${item.id}/thumb.png?v=${encodeURIComponent(item.updatedAt)}` : null,
    }));
    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json(entries);
  });

  app.get('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const item = await store.get(userOf(req), type, id);
    if (!item) throw Object.assign(new Error('Objet introuvable'), { status: 404 });
    // Une fiche d'une version antérieure est complétée avec les valeurs par défaut.
    item.params = sanitize(specs[type], item.params);
    res.json(item);
  });

  app.get('/api/library/:type/:id/thumb.png', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const png = await store.thumbnail(userOf(req), type, id);
    if (!png) throw Object.assign(new Error('Vignette introuvable'), { status: 404 });
    res.type('png').send(png);
  });

  app.put('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const user = userOf(req);
    const { name, params, thumbnail } = req.body as { name: string; params: unknown; thumbnail?: string };
    const prev = await store.get(user, type, id);
    const now = new Date().toISOString();
    const item: LibraryItem = {
      id,
      type,
      name: String(name || 'Sans nom').slice(0, 80),
      version: specs[type].version,
      params: sanitize(specs[type], params),
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    const png = thumbnail?.startsWith('data:image/png;base64,') ? Buffer.from(thumbnail.split(',')[1], 'base64') : undefined;
    await store.put(user, item, png);
    res.json(item);
  });

  app.delete('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    await store.remove(userOf(req), type, id);
    res.json({ ok: true });
  });

  // En production, le serveur sert aussi l'interface compilée.
  const dist = join(ROOT, 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
  }

  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ((err.status ?? 500) >= 500) console.error(err.message);
    res.status(err.status ?? 500).json({ error: err.message });
  });

  return app;
}
