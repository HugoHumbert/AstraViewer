import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import { MemoryUsage } from '../server/usage.ts';
import { MemoryBetaInvites } from '../server/beta.ts';
import type { Accounts } from '../server/accounts.ts';

// Bêta sur invitation : seuls les comptes dont l'adresse est sur la liste se servent du service.
const accounts: Accounts = {
  client: { url: 'https://exemple.supabase.co', publishableKey: 'sb_publishable_test' },
  async verify(token) {
    if (token === 'jeton-alice') return { id: '11111111-1111-4111-8111-111111111111', email: 'Alice@Exemple.fr' };
    if (token === 'jeton-bea') return { id: '33333333-3333-4333-8333-333333333333', email: 'bea@exemple.fr' };
    return token === 'jeton-sans-adresse' ? { id: '44444444-4444-4444-8444-444444444444', email: null } : null;
  },
  async remove() {},
};
const invites = new MemoryBetaInvites(['alice@exemple.fr']);

let dir: string;
let server: Server;
let base: string;

async function call(method: string, path: string, token: string) {
  const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json().catch(() => null) };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astra-beta-'));
  process.env.ASTRA_KEYS_FILE = join(dir, 'keys.json');
  const service = { provider: 'claude' as const, model: 'claude-haiku-5-5', usage: new MemoryUsage(), promptsPerDay: 2, maxItems: 2, invites };
  server = createApp(new FileStore(join(dir, 'library')), { accounts, service }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

describe('bêta sur invitation', () => {
  it('laisse passer une adresse invitée (casse ignorée)', async () => {
    expect((await call('GET', '/api/library/star', 'jeton-alice')).status).toBe(200);
    const session = (await call('GET', '/api/session', 'jeton-alice')).body;
    expect(session.notInvited).toBeUndefined();
    expect(session.quota).toBeTruthy();
  });

  it('refuse un compte hors de la liste, la session dit pourquoi', async () => {
    for (const token of ['jeton-bea', 'jeton-sans-adresse']) {
      const res = await call('GET', '/api/library/star', token);
      expect(res).toEqual({ status: 403, body: { error: 'Adresse non invitée à la bêta', code: 'notInvited' } });
      const session = await call('GET', '/api/session', token);
      expect(session.status).toBe(200);
      expect(session.body.notInvited).toBe(true);
      expect(session.body.quota).toBeUndefined();
    }
  });

  it('invitation et retrait prennent effet', async () => {
    await invites.add(' BEA@exemple.fr ', 'essai');
    expect((await call('GET', '/api/library/star', 'jeton-bea')).status).toBe(200);
    expect((await invites.list()).map((i) => i.email)).toEqual(['alice@exemple.fr', 'bea@exemple.fr']);
    expect(await invites.remove('bea@exemple.fr')).toBe(true);
    expect(await invites.remove('bea@exemple.fr')).toBe(false);
    expect((await call('GET', '/api/library/star', 'jeton-bea')).status).toBe(403);
  });

  it('un compte supprimé quitte la liste ; un compte non invité peut quand même se supprimer', async () => {
    expect((await call('DELETE', '/api/account', 'jeton-bea')).status).toBe(200);
    await invites.add('alice@exemple.fr');
    expect((await call('DELETE', '/api/account', 'jeton-alice')).status).toBe(200);
    expect(await invites.has('alice@exemple.fr')).toBe(false);
  });
});
