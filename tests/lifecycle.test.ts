import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import { MemoryUsage, usageDay } from '../server/usage.ts';
import { Lifecycle } from '../server/lifecycle.ts';
import type { Accounts } from '../server/accounts.ts';
import { forgetKeys } from '../server/aiKeys.ts';

// Service hébergé : `/healthz` pour l'hébergeur, arrêt propre à chaque déploiement.
const ALICE = '11111111-1111-4111-8111-111111111111';
const accounts: Accounts = {
  client: { url: 'https://exemple.supabase.co', publishableKey: 'sb_publishable_test' },
  async verify(token) {
    return token === 'jeton-alice' ? { id: ALICE, email: 'alice@exemple.fr' } : null;
  },
};
const realFetch = globalThis.fetch;

/** Claude simulé, qui met `ms` à répondre. */
function slowClaude(ms: number) {
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-serveur');
  vi.stubGlobal('fetch', vi.fn(async () => {
    await new Promise((r) => setTimeout(r, ms));
    const content = [{ type: 'text', text: JSON.stringify({ name: 'Ardent', params: { seed: 3 } }) }];
    return new Response(
      JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }),
      { headers: { 'content-type': 'application/json' } },
    );
  }));
}

let dir: string | null = null;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetKeys();
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});

async function start(lifecycle: Lifecycle) {
  dir = await mkdtemp(join(tmpdir(), 'astra-life-'));
  process.env.ASTRA_KEYS_FILE = join(dir, 'keys.json');
  const usage = new MemoryUsage();
  const service = { provider: 'claude' as const, model: 'claude-haiku-5-5', usage, promptsPerDay: 5, maxItems: 5 };
  const server: Server = createApp(new FileStore(join(dir, 'library')), { accounts, service, lifecycle }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const generate = () =>
    realFetch(base + '/api/llm/generate', {
      method: 'POST',
      headers: { authorization: 'Bearer jeton-alice', 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'star', prompt: 'une naine rouge', provider: 'claude', model: 'x' }),
    });
  return { server, base, usage, generate };
}

describe('vérification d’état', () => {
  it('prête si la base répond, résultat gardé quelques secondes', async () => {
    let calls = 0;
    let fail = false;
    const life = new Lifecycle({ cacheMs: 1000, check: async () => { calls++; if (fail) throw new Error('base injoignable'); } });
    expect(await life.ready(0)).toBe(true);
    fail = true;
    expect(await life.ready(500)).toBe(true);
    expect(calls).toBe(1);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await life.ready(Date.now() + 5000)).toBe(false);
    expect(await new Lifecycle().ready()).toBe(true);
  });

  it('`/healthz` sans connexion, 503 si la base ne répond pas', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { server, base } = await start(new Lifecycle({ check: async () => { throw new Error('panne'); } }));
    const res = await realFetch(base + '/healthz');
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    server.close();
  });
});

describe('arrêt propre', () => {
  it('annonce l’arrêt, laisse finir l’appel à l’IA en cours, puis ne prend plus personne', async () => {
    slowClaude(600);
    const life = new Lifecycle({ announceMs: 200, graceMs: 5000 });
    const { server, base, usage, generate } = await start(life);
    expect((await realFetch(base + '/healthz')).status).toBe(200);
    const pending = generate();
    await new Promise((r) => setTimeout(r, 100));
    const stopped = life.stop(server);
    // Pendant l'annonce : l'hébergeur voit l'arrêt, une requête arrivée quand même est servie.
    const health = await realFetch(base + '/healthz');
    expect(health.status).toBe(503);
    expect(await health.json()).toEqual({ ok: false, draining: true });
    expect((await realFetch(base + '/api/session', { headers: { authorization: 'Bearer jeton-alice' } })).status).toBe(200);
    // L'appel commencé avant l'arrêt se termine normalement, son prompt est compté.
    const res = await pending;
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe('Ardent');
    await stopped;
    expect(await usage.used(ALICE, usageDay())).toBe(1);
    await expect(realFetch(base + '/healthz')).rejects.toThrow();
  });

  it('coupe ce qui dépasse le délai', async () => {
    slowClaude(3000);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const life = new Lifecycle({ announceMs: 0, graceMs: 200 });
    const { server, generate } = await start(life);
    const pending = generate().then((r) => r.status, () => 'coupé');
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    await life.stop(server);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(await pending).toBe('coupé');
  });
});
