import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import { defaults } from '../shared/spec.ts';
import { specs } from '../shared/registry.ts';

let dir: string;
let server: Server;
let base: string;
const realFetch = globalThis.fetch;

async function call(method: string, path: string, body?: unknown, user?: string) {
  const headers: Record<string, string> = {};
  if (body) headers['content-type'] = 'application/json';
  if (user) headers['x-test-user'] = user;
  const res = await realFetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

/** Simule Ollama en renvoyant toujours la même réponse du modèle. */
function fakeOllama(reply: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ message: { content: JSON.stringify(reply) } })));
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astra-'));
  // Utilisateur choisi par un en-tête, pour vérifier le cloisonnement en attendant les vrais comptes.
  server = createApp(new FileStore(dir), { userOf: (req) => String(req.headers['x-test-user'] ?? 'local') }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('bibliothèque', () => {
  const thumb = 'data:image/png;base64,iVBORw0KGgo=';

  it('liste vide au départ', async () => {
    expect(await call('GET', '/api/library/planet')).toEqual({ status: 200, body: [] });
  });

  it('enregistre, relit, liste et supprime', async () => {
    const saved = await call('PUT', '/api/library/planet/terra-1', { name: 'Terra', params: { seed: 5 }, thumbnail: thumb });
    expect(saved.status).toBe(200);
    expect(saved.body.params.seed).toBe(5);
    expect(saved.body.params.terrain).toEqual((defaults(specs.planet) as any).terrain);

    expect((await call('GET', '/api/library/planet/terra-1')).body.name).toBe('Terra');

    const list = await call('GET', '/api/library/planet');
    expect(list.body).toHaveLength(1);
    expect(list.body[0].thumb).toMatch(/^\/api\/library\/planet\/terra-1\/thumb\.png/);

    const again = await call('PUT', '/api/library/planet/terra-1', { name: 'Terra 2', params: {} });
    expect(again.body.createdAt).toBe(saved.body.createdAt);

    expect((await call('DELETE', '/api/library/planet/terra-1')).status).toBe(200);
    expect((await call('GET', '/api/library/planet/terra-1')).status).toBe(404);
  });

  it('cloisonne les bibliothèques par utilisateur', async () => {
    await call('PUT', '/api/library/planet/secret-1', { name: 'À Alice', params: {} }, 'alice');
    expect((await call('GET', '/api/library/planet', undefined, 'alice')).body).toHaveLength(1);
    expect((await call('GET', '/api/library/planet', undefined, 'bob')).body).toHaveLength(0);
    expect((await call('GET', '/api/library/planet/secret-1', undefined, 'bob')).status).toBe(404);
    await call('DELETE', '/api/library/planet/secret-1', undefined, 'bob');
    expect((await call('GET', '/api/library/planet/secret-1', undefined, 'alice')).status).toBe(200);
  });

  it('refuse les identifiants dangereux et les types inconnus', async () => {
    expect((await call('PUT', '/api/library/planet/..%2F..%2Fx', { name: 'x', params: {} })).status).toBe(400);
    expect((await call('PUT', '/api/library/planet/ABC', { name: 'x', params: {} })).status).toBe(400);
    expect((await call('GET', '/api/library/vaisseau')).status).toBe(404);
  });
});

describe('génération par IA', () => {
  it('valide la réponse du modèle et garde la graine en modification', async () => {
    const fake = fakeOllama({ name: 'Ardent', params: { kind: 'gas', seed: 42, gas: { bands: 999, color1: 'rouge' } } });
    try {
      const res = await call('POST', '/api/llm/generate', {
        type: 'planet',
        prompt: 'une géante gazeuse',
        provider: 'ollama',
        model: 'test',
        current: { name: 'Nouvelle planète', params: defaults(specs.planet) },
      });
      expect(res.status).toBe(200);
      expect(res.body.name).toBe('Ardent');
      expect(res.body.params.kind).toBe('gas');
      expect(res.body.params.seed).toBe(42);
      expect(res.body.params.gas.bands).toBe(40);
      expect(res.body.params.gas.color1).toMatch(/^#[0-9a-f]{6}$/);
      const sent = JSON.parse(fake.mock.calls[0][1]!.body as string);
      expect(sent.format.required).toEqual(['name', 'params']);
      expect(sent.think).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('tire une nouvelle graine pour un objet vierge', async () => {
    fakeOllama({ name: 'X', params: { seed: 42 } });
    try {
      const seeds = new Set<number>();
      for (let i = 0; i < 5; i++) {
        const res = await call('POST', '/api/llm/generate', {
          type: 'planet', prompt: 'x', provider: 'ollama', model: 't',
          current: { name: 'Nouvelle planète', params: {} }, randomizeSeed: true,
        });
        seeds.add(res.body.params.seed);
      }
      expect(seeds.size).toBeGreaterThan(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuse un prompt vide', async () => {
    expect((await call('POST', '/api/llm/generate', { type: 'planet', prompt: ' ', provider: 'ollama', model: 't' })).status).toBe(400);
  });
});

describe('composition de vue', () => {
  it('charge les objets cités de la bibliothèque, laisse à créer les autres, garde le fond en modification', async () => {
    await call('PUT', '/api/library/planet/tata-1', { name: 'Tata', params: { seed: 77 } });
    const fake = fakeOllama({
      name: 'Plan large',
      skybox: { libraryId: '', keep: false, description: 'red nebula' },
      elements: [
        { type: 'planet', label: 'Tata', libraryId: 'tata-1', keep: -1, description: '', x: 0.6, y: 0, size: 0.7 },
        { type: 'planet', label: 'Lune', libraryId: 'inconnu', keep: -1, description: 'grey moon', x: -0.6, y: 0.6, size: 0.1 },
        { type: 'vaisseau', label: 'X', libraryId: '', keep: -1, description: 'x', x: 0, y: 0, size: 0.1 },
        { type: 'star', label: 'Soleil', libraryId: '', keep: -1, description: 'sun', x: 0.2, y: 0.5, size: 0.05 },
      ],
      // Index dans la liste brute du modèle (l'élément invalide « vaisseau » est retiré ensuite).
      lightFrom: 3,
      camera: { fov: 40 },
      light: { azimuth: 50, elevation: 10 },
    });
    try {
      const res = await call('POST', '/api/llm/compose', { prompt: 'Tata à droite et une lune', provider: 'ollama', model: 't' });
      expect(res.status).toBe(200);
      expect(res.body.elements).toHaveLength(3);
      expect(res.body.lightFrom).toBe(2);
      expect(res.body.elements[2].type).toBe('star');
      expect(res.body.elements[0].library.name).toBe('Tata');
      expect(res.body.elements[0].library.params.seed).toBe(77);
      expect(res.body.elements[1].library).toBeNull();
      expect(res.body.elements[1].description).toBe('grey moon');
      // Objet principal à droite, demande muette sur la lumière : éclairé depuis la gauche.
      expect(res.body.light.azimuth).toBeLessThan(0);
      // Le catalogue de la bibliothèque a bien été envoyé au modèle.
      const sent = JSON.parse(fake.mock.calls[0][1]!.body as string);
      expect(sent.messages[1].content).toContain('tata-1');

      const edit = await call('POST', '/api/llm/compose', {
        prompt: 'agrandis la lune', provider: 'ollama', model: 't',
        current: { name: 'Plan large', skybox: 'Nébuleuse', elements: [{ type: 'planet', name: 'Tata', x: 0.6, y: 0, size: 0.7 }, { type: 'planet', name: 'Lune', x: -0.6, y: 0.6, size: 0.1 }], lightFrom: -1, fov: 30, light: { azimuth: -120, elevation: 40 } },
      });
      expect(edit.body.skybox.keep).toBe(true);
      // La demande ne parle pas de lumière : celle de la vue est gardée.
      expect(edit.body.light).toEqual({ azimuth: -120, elevation: 40 });
      expect(edit.body.camera.fov).toBe(30);
      expect(edit.body.elements[1].keep).toBe(1);
    } finally {
      vi.unstubAllGlobals();
      await call('DELETE', '/api/library/planet/tata-1');
    }
  });
});

describe('IA indisponible', () => {
  it('distingue Ollama absent et Ollama sans modèle', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed'); }));
    let st = (await call('GET', '/api/llm/status')).body.providers[0];
    expect(st).toMatchObject({ available: false, reason: 'offline' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ models: [] }))));
    st = (await call('GET', '/api/llm/status')).body.providers[0];
    expect(st).toMatchObject({ available: false, reason: 'noModel', install: { model: expect.any(String) } });
    vi.unstubAllGlobals();
  });

  it('installe seulement le modèle recommandé et relaie la progression', async () => {
    const lines = ['{"status":"pulling","total":10,"completed":5}', '{"status":"success"}'].join(String.fromCharCode(10));
    const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(lines));
    vi.stubGlobal('fetch', fn);
    const res = await realFetch(base + '/api/llm/pull', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'autre:70b' }) });
    const out = (await res.text()).trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l));
    vi.unstubAllGlobals();
    expect(out.map((o) => o.status)).toEqual(['pulling', 'success']);
    const sent = JSON.parse(String(fn.mock.calls[0][1]?.body));
    expect(sent.model).not.toBe('autre:70b');
  });
});

describe('contexte des prompts', () => {
  it('envoie les derniers prompts, sans la liste des lunes, et garde les lunes de l’objet modifié', async () => {
    const fn = fakeOllama({ name: 'Terra', params: { kind: 'terrestrial', rings: { enabled: true } } });
    const params = defaults(specs.planet) as any;
    params.moons = [{ name: 'Lune 1', size: 0.27, distance: 3, orbit: 25, spin: 0, params: defaults(specs.planet) }];
    const res = await call('POST', '/api/llm/generate', {
      type: 'planet', prompt: 'encore plus', provider: 'ollama', model: 'm',
      current: { name: 'Terra', params }, history: ['ajoute des anneaux', 'plus larges'],
    });
    vi.unstubAllGlobals();
    const body = JSON.parse(String(fn.mock.calls[0][1]?.body));
    const user = body.messages[1].content as string;
    expect(user).toContain('- ajoute des anneaux');
    expect(user).toContain('- plus larges');
    expect(user).not.toContain('Lune 1');
    expect(res.body.params.moons).toHaveLength(1);
    expect(res.body.params.moons[0].name).toBe('Lune 1');
  });
});
