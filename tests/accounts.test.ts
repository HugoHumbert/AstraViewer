import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import type { Accounts } from '../server/accounts.ts';

// Service en ligne : comptes simulés (un jeton = un utilisateur), bibliothèque en fichiers temporaires.
const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const accounts: Accounts = {
  client: { url: 'https://exemple.supabase.co', publishableKey: 'sb_publishable_test' },
  async verify(token) {
    if (token === 'jeton-alice') return { id: ALICE, email: 'alice@exemple.fr' };
    if (token === 'jeton-bob') return { id: BOB, email: null };
    return null;
  },
  async remove(id) {
    removed.push(id);
  },
};
/** Comptes supprimés (`DELETE /api/account`). */
const removed: string[] = [];

let dir: string;
let server: Server;
let base: string;

async function call(method: string, path: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astra-accounts-'));
  server = createApp(new FileStore(dir), { accounts }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('service en ligne : comptes', () => {
  it('la session donne de quoi se connecter, sans compte tant que le jeton manque', async () => {
    const r = await call('GET', '/api/session');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ demo: false, accounts: accounts.client });
  });

  it('la session nomme le compte connecté', async () => {
    expect((await call('GET', '/api/session', 'jeton-alice')).body.user).toEqual({ email: 'alice@exemple.fr' });
  });

  it('refuse l’API sans jeton ou avec un jeton invalide', async () => {
    for (const token of [undefined, 'faux']) {
      const r = await call('GET', '/api/library/planet', token);
      expect(r.status).toBe(401);
      expect(r.body.code).toBe('signIn');
    }
    // Un en-tête mal formé ne passe pas non plus.
    const res = await fetch(`${base}/api/library/planet`, { headers: { authorization: 'jeton-alice' } });
    expect(res.status).toBe(401);
  });

  it('chaque compte a sa bibliothèque', async () => {
    const saved = await call('PUT', '/api/library/planet/terra', 'jeton-alice', { name: 'Terra', params: {} });
    expect(saved.status).toBe(200);
    expect((await call('GET', '/api/library/planet', 'jeton-alice')).body.map((e: { id: string }) => e.id)).toEqual(['terra']);
    expect((await call('GET', '/api/library/planet', 'jeton-bob')).body).toEqual([]);
    expect((await call('GET', '/api/library/planet/terra', 'jeton-bob')).status).toBe(404);
    // Bob ne peut pas supprimer la création d'Alice (il supprime seulement chez lui).
    await call('DELETE', '/api/library/planet/terra', 'jeton-bob');
    expect((await call('GET', '/api/library/planet/terra', 'jeton-alice')).status).toBe(200);
  });

  it('interdit ce qui touche à la machine du serveur', async () => {
    const forbidden: [string, string, unknown?][] = [
      ['GET', '/api/settings/keys'],
      ['PUT', '/api/settings/keys/claude', { key: 'sk-ant-xxxxxxxxxxxxxxxxxxxxxxxx' }],
      ['DELETE', '/api/settings/keys/claude'],
      ['GET', '/api/settings/library'],
      ['POST', '/api/settings/library/pick', { title: 'x' }],
      ['POST', '/api/llm/pull'],
    ];
    for (const [method, path, body] of forbidden) {
      const r = await call(method, path, 'jeton-alice', body);
      expect(r.status, `${method} ${path}`).toBe(403);
    }
  });

  it('refuse un corps de requête démesuré (2 Mo au plus hors application locale)', async () => {
    const r = await call('PUT', '/api/library/planet/enorme', 'jeton-alice', { name: 'Énorme', params: {}, thumbnail: 'x'.repeat(3 * 1024 * 1024) });
    expect(r.status).toBe(413);
    expect((await call('GET', '/api/library/planet/enorme', 'jeton-alice')).status).toBe(404);
  });

  it('supprime le compte avec toutes ses créations, sans toucher aux autres', async () => {
    const thumbnail = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await call('PUT', '/api/library/planet/terra', 'jeton-alice', { name: 'Terra', params: {}, thumbnail });
    await call('PUT', '/api/library/star/sol', 'jeton-alice', { name: 'Sol', params: {} });
    await call('PUT', '/api/library/planet/mars', 'jeton-bob', { name: 'Mars', params: {} });
    expect(await call('DELETE', '/api/account')).toMatchObject({ status: 401 });

    expect(await call('DELETE', '/api/account', 'jeton-alice')).toEqual({ status: 200, body: { ok: true } });
    expect(removed).toEqual([ALICE]);
    expect(await readdir(join(dir, 'users', ALICE, 'planet'))).toEqual([]);
    expect(await readdir(join(dir, 'users', ALICE, 'star'))).toEqual([]);
    expect((await call('GET', '/api/library/planet/mars', 'jeton-bob')).status).toBe(200);
  });
});

describe('suppression du compte hors du service en ligne', () => {
  it('refusée dans l’application locale', async () => {
    const local = createApp(new FileStore(dir)).listen(0);
    await new Promise((r) => local.once('listening', r));
    const res = await fetch(`http://127.0.0.1:${(local.address() as { port: number }).port}/api/account`, { method: 'DELETE' });
    local.close();
    expect(res.status).toBe(403);
  });
});
