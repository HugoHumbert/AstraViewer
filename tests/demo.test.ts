import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp, DEMO_COOKIE, MAX_PROMPT } from '../server/app.ts';
import { DemoInvites } from '../server/demo.ts';
import { AiQueue } from '../server/queue.ts';
import { FileStore } from '../server/store.ts';

const realFetch = globalThis.fetch;

describe('invitations', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'astra-demo-'));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('crée, reconnaît, renouvelle et retire', () => {
    const inv = new DemoInvites(dir);
    const { invite, token } = inv.create({ name: 'Alice', days: 2, promptsPerDay: 3 });
    expect(invite.id).toMatch(/^g-[0-9a-f]{8}$/);
    expect(JSON.stringify(inv.list())).not.toContain(token); // seule l'empreinte est gardée
    expect(inv.check(token)).toEqual({ status: 'ok', invite });
    expect(inv.check('mauvais').status).toBe('unknown');
    expect(inv.check(undefined).status).toBe('unknown');

    const renewed = inv.renew(invite.id)!;
    expect(inv.check(token).status).toBe('unknown');
    expect(inv.check(renewed.token).invite?.id).toBe(invite.id);

    expect(inv.revoke(invite.id)).toBe(true);
    expect(inv.check(renewed.token).status).toBe('revoked');
    expect(inv.revoke('g-inconnu')).toBe(false);
  });

  it('voit les invitations ajoutées par une autre instance (la commande, serveur lancé)', () => {
    const server = new DemoInvites(dir);
    server.list();
    const { token } = new DemoInvites(dir).create({ name: 'Bob' });
    expect(server.check(token).status).toBe('ok');
  });

  it('expire', () => {
    let now = new Date('2026-10-27T12:00:00Z');
    const inv = new DemoInvites(dir, () => now);
    const { token } = inv.create({ name: 'Carla', days: 1 });
    now = new Date('2026-10-28T11:59:00Z');
    expect(inv.check(token).status).toBe('ok');
    now = new Date('2026-10-28T12:00:00Z');
    expect(inv.check(token).status).toBe('expired');
  });

  it('quota par jour, rendu si l’appel échoue, remis à zéro le lendemain', () => {
    let now = new Date('2026-10-27T08:00:00Z');
    const inv = new DemoInvites(dir, () => now);
    const { invite } = inv.create({ name: 'Dan', promptsPerDay: 2 });
    expect(inv.consume(invite)).toBe(true);
    expect(inv.consume(invite)).toBe(true);
    expect(inv.consume(invite)).toBe(false);
    inv.refund(invite);
    expect(inv.quota(invite)).toEqual({ used: 1, limit: 2 });
    // Les compteurs survivent à un redémarrage du serveur.
    expect(new DemoInvites(dir, () => now).quota(invite).used).toBe(1);
    now = new Date('2026-10-28T08:00:00Z');
    expect(inv.quota(invite).used).toBe(0);
  });
});

describe("file d'attente de l'IA", () => {
  it('une demande à la fois, dans l’ordre, et refus au-delà de la file', async () => {
    const queue = new AiQueue(1, 2);
    const order: string[] = [];
    let release!: () => void;
    const first = queue.run(() => new Promise<void>((r) => (release = () => (order.push('a'), r()))));
    const second = queue.run(async () => void order.push('b'));
    const third = queue.run(async () => void order.push('c'));
    expect(queue.size).toBe(3);
    await expect(queue.run(async () => {})).rejects.toMatchObject({ status: 503, code: 'busy' });
    release();
    await Promise.all([first, second, third]);
    expect(order).toEqual(['a', 'b', 'c']);
    expect(queue.size).toBe(0);
  });

  it('une erreur libère la place', async () => {
    const queue = new AiQueue(1, 0);
    await expect(queue.run(async () => { throw new Error('x'); })).rejects.toThrow('x');
    await expect(queue.run(async () => 1)).resolves.toBe(1);
  });
});

describe('serveur en mode démo', () => {
  let dir: string;
  let server: Server;
  let base: string;
  let invites: DemoInvites;
  let alice: string;
  let bob: string;

  /** Ollama simulé : un modèle installé, et une réponse fixe du modèle. */
  const chat = vi.fn(async (_body: Record<string, unknown>) => ({ name: 'Ardent', params: { seed: 1 } }));
  function fakeOllama() {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen3:8b' }, { name: 'qwen3.6' }] }));
      const reply = await chat(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ message: { content: JSON.stringify(reply) } }));
    }));
  }

  async function call(method: string, path: string, token?: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (body) headers['content-type'] = 'application/json';
    if (token) headers.cookie = `${DEMO_COOKIE}=${token}`;
    const res = await realFetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
  }

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'astra-demo-app-'));
    invites = new DemoInvites(join(dir, 'demo'));
    alice = invites.create({ name: 'Alice', promptsPerDay: 2 }).token;
    bob = invites.create({ name: 'Bob' }).token;
    server = createApp(new FileStore(join(dir, 'library')), { demo: invites }).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sans invitation : session vide et API fermée', async () => {
    expect((await call('GET', '/api/session')).body).toEqual({ demo: true });
    const r = await call('GET', '/api/library/planet');
    expect(r.status).toBe(401);
    expect(r.body.code).toBe('invite');
    expect((await call('GET', '/api/library/planet', 'faux-jeton')).status).toBe(401);
  });

  it('le lien d’invitation pose un cookie de session HttpOnly', async () => {
    const r = await call('GET', `/join/${alice}`);
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/');
    const set = r.headers.get('set-cookie')!;
    expect(set).toContain(`${DEMO_COOKIE}=${alice}`);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);

    const bad = await call('GET', '/join/inconnu');
    expect(bad.headers.get('location')).toBe('/?invite=unknown');
  });

  it('chaque invité a sa bibliothèque', async () => {
    expect((await call('PUT', '/api/library/planet/p-1', alice, { name: 'À Alice', params: {} })).status).toBe(200);
    expect((await call('GET', '/api/library/planet', alice)).body).toHaveLength(1);
    expect((await call('GET', '/api/library/planet', bob)).body).toHaveLength(0);
    expect((await call('GET', '/api/library/planet/p-1', bob)).status).toBe(404);
  });

  it('un seul modèle, imposé ; pas d’installation', async () => {
    fakeOllama();
    const status = await call('GET', '/api/llm/status', bob);
    expect(status.body.providers[0].models).toEqual(['qwen3:8b']);
    await call('POST', '/api/llm/generate', bob, { type: 'planet', prompt: 'une planète', provider: 'ollama', model: 'qwen3.6' });
    expect(chat.mock.calls.at(-1)![0].model).toBe('qwen3:8b');
    expect((await call('POST', '/api/llm/pull', bob)).status).toBe(403);
  });

  it('quota par invité, affiché dans la session', async () => {
    fakeOllama();
    const gen = () => call('POST', '/api/llm/generate', alice, { type: 'planet', prompt: 'une planète', provider: 'ollama', model: 'x' });
    expect((await gen()).status).toBe(200);
    // Un appel qui échoue ne compte pas.
    chat.mockRejectedValueOnce(new Error('panne'));
    expect((await gen()).status).toBe(500);
    expect((await call('GET', '/api/session', alice)).body.guest).toMatchObject({ name: 'Alice', prompts: { used: 1, limit: 2 } });
    expect((await gen()).status).toBe(200);
    const over = await gen();
    expect(over.status).toBe(429);
    expect(over.body.code).toBe('quota');
  });

  it('refuse les prompts démesurés', async () => {
    const r = await call('POST', '/api/llm/generate', bob, { type: 'planet', prompt: 'x'.repeat(MAX_PROMPT + 1), provider: 'ollama', model: 'x' });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('promptTooLong');
  });

  it('une invitation retirée ferme l’accès aussitôt', async () => {
    const { invite, token } = invites.create({ name: 'Éphémère' });
    expect((await call('GET', '/api/library/star', token)).status).toBe(200);
    new DemoInvites(join(dir, 'demo')).revoke(invite.id);
    expect((await call('GET', '/api/library/star', token)).status).toBe(401);
  });
});

describe('tunnel', () => {
  it("prend l'adresse du tunnel, pas celle du service de Cloudflare", async () => {
    const { QUICK_URL } = await import('../server/tunnel.ts');
    const err = 'ERR Error unmarshaling QuickTunnel response: failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel"';
    expect(QUICK_URL.exec(err)).toBeNull();
    const ok = 'INF |  https://exposed-opposed-jean-warren.trycloudflare.com                               |';
    expect(QUICK_URL.exec(ok)?.[0]).toBe('https://exposed-opposed-jean-warren.trycloudflare.com');
  });
});
