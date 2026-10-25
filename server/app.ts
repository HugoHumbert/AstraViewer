import express from 'express';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitize } from '../shared/spec.ts';
import { specs, type GenerateRequest, type LibraryEntry, type LibraryItem } from '../shared/registry.ts';
import { generate, llmStatus } from './llm.ts';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

function checkType(type: string) {
  if (!specs[type]) throw Object.assign(new Error(`Type inconnu : ${type}`), { status: 404 });
}
function checkId(id: string) {
  if (!ID.test(id)) throw Object.assign(new Error(`Identifiant invalide : ${id}`), { status: 400 });
}

export function createApp(library: string) {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  const typeDir = (type: string) => join(library, type);

  // Les erreurs des routes async remontent au gestionnaire d'erreurs (Express 5).
  app.get('/api/llm/status', async (_req, res) => {
    res.json(await llmStatus());
  });

  app.post('/api/llm/generate', async (req, res) => {
    const body = req.body as GenerateRequest;
    checkType(body.type);
    if (!body.prompt?.trim()) throw Object.assign(new Error('Prompt vide'), { status: 400 });
    res.json(await generate(specs[body.type], body));
  });

  app.get('/api/library/:type', async (req, res) => {
    const { type } = req.params;
    checkType(type);
    const dir = typeDir(type);
    if (!existsSync(dir)) return void res.json([]);
    const entries: LibraryEntry[] = [];
    for (const f of await readdir(dir)) {
      if (!f.endsWith('.json')) continue;
      const item = JSON.parse(await readFile(join(dir, f), 'utf8')) as LibraryItem;
      const thumb = existsSync(join(dir, `${item.id}.png`)) ? `/api/library/${type}/${item.id}/thumb.png?v=${encodeURIComponent(item.updatedAt)}` : null;
      entries.push({ id: item.id, type, name: item.name, updatedAt: item.updatedAt, thumb });
    }
    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json(entries);
  });

  app.get('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const file = join(typeDir(type), `${id}.json`);
    if (!existsSync(file)) throw Object.assign(new Error('Objet introuvable'), { status: 404 });
    const item = JSON.parse(await readFile(file, 'utf8')) as LibraryItem;
    // Une fiche d'une version antérieure est complétée avec les valeurs par défaut.
    item.params = sanitize(specs[type], item.params);
    res.json(item);
  });

  app.get('/api/library/:type/:id/thumb.png', (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    res.sendFile(join(typeDir(type), `${id}.png`));
  });

  app.put('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const { name, params, thumbnail } = req.body as { name: string; params: unknown; thumbnail?: string };
    const dir = typeDir(type);
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${id}.json`);
    const now = new Date().toISOString();
    const prev = existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as LibraryItem) : null;
    const item: LibraryItem = {
      id,
      type,
      name: String(name || 'Sans nom').slice(0, 80),
      version: specs[type].version,
      params: sanitize(specs[type], params),
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    await writeFile(file, JSON.stringify(item, null, 2));
    if (thumbnail?.startsWith('data:image/png;base64,')) {
      await writeFile(join(dir, `${id}.png`), Buffer.from(thumbnail.split(',')[1], 'base64'));
    }
    res.json(item);
  });

  app.delete('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    await rm(join(typeDir(type), `${id}.json`), { force: true });
    await rm(join(typeDir(type), `${id}.png`), { force: true });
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
