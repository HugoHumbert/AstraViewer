import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import { forgetKeys } from '../server/aiKeys.ts';
import { MemoryUsage, usageDay } from '../server/usage.ts';
import type { Accounts } from '../server/accounts.ts';

// Service en ligne, étape 2 : IA fournie (Claude imposé, réponses simulées) et quotas par compte.
const ALICE = '11111111-1111-4111-8111-111111111111';
const BEA = '33333333-3333-4333-8333-333333333333';
const accounts: Accounts = {
  client: { url: 'https://exemple.supabase.co', publishableKey: 'sb_publishable_test' },
  async verify(token) {
    if (token === 'jeton-alice') return { id: ALICE, email: 'alice@exemple.fr' };
    return token === 'jeton-bea' ? { id: BEA, email: 'bea@exemple.fr' } : null;
  },
};
const realFetch = globalThis.fetch;
const usage = new MemoryUsage();
const MODEL = 'claude-haiku-5-5';

let dir: string;
let server: Server;
let base: string;
/** Requêtes parties vers Anthropic. */
let sent: { url: string; body: any }[] = [];
let failClaude = false;
/** Graine de la prochaine fiche simulée : chaque création est différente. */
let seed = 7;
/** Réponse simulée à une composition de vue : deux étoiles à créer. */
const element = (label: string) => ({ type: 'star', label, libraryId: '', keep: -1, description: 'a red dwarf', edit: '', x: 0, y: 0, size: 0.3, behind: -1 });
const composed = {
  name: 'Vue',
  skybox: { libraryId: '', keep: true, description: '', edit: '' },
  elements: [element('A'), element('B')],
  lightFrom: -1,
  camera: { fov: 50 },
  light: { azimuth: 0, elevation: 20, color: '#ffffff' },
};

function stubClaude() {
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (failClaude) return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'panne' } }), { status: 500, headers: { 'content-type': 'application/json' } });
    const answer = JSON.stringify(init?.body).includes('lightFrom') ? composed : { name: 'Ardent', params: { seed: seed++ } };
    const content = [{ type: 'text', text: JSON.stringify(answer) }];
    return new Response(
      JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } }),
      { headers: { 'content-type': 'application/json' } },
    );
  }));
}

async function call(method: string, path: string, body?: unknown, token = 'jeton-alice') {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (body) headers['content-type'] = 'application/json';
  const res = await realFetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const generate = () => call('POST', '/api/llm/generate', { type: 'star', prompt: 'une naine rouge', provider: 'ollama', model: 'qwen3:8b' });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astra-service-'));
  // Jamais le vrai fichier de clés de la machine.
  process.env.ASTRA_KEYS_FILE = join(dir, 'keys.json');
  const service = { provider: 'claude' as const, model: MODEL, usage, promptsPerDay: 2, maxItems: 2 };
  server = createApp(new FileStore(join(dir, 'library')), { accounts, service }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetKeys();
  failClaude = false;
});

describe('service en ligne : IA fournie et quotas', () => {
  it('le statut ne montre que l’IA fournie et son modèle, sans rien sur la clé', async () => {
    stubClaude();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-serveur');
    const st = (await call('GET', '/api/llm/status')).body.providers;
    expect(st).toHaveLength(1);
    expect(st[0]).toMatchObject({ id: 'claude', available: true, models: [MODEL], defaultModel: MODEL });
    expect(JSON.stringify(st)).not.toContain('sk-test');
    // Le statut ne coûte rien : aucun appel à Anthropic.
    expect(sent.filter((s) => s.url.includes('anthropic.com'))).toEqual([]);
  });

  it('impose Claude et son modèle, compte les prompts du jour, refuse au-delà', async () => {
    stubClaude();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-serveur');
    // Le navigateur demandait l'IA locale : c'est quand même l'IA fournie qui répond.
    expect((await generate()).status).toBe(200);
    expect(sent[0].url).toContain('anthropic.com');
    expect(sent[0].body.model).toBe(MODEL);
    expect((await call('GET', '/api/session')).body.quota.prompts).toEqual({ used: 1, limit: 2 });

    // Un appel qui échoue rend son prompt.
    failClaude = true;
    // Message simple, sans le détail du fournisseur (l'utilisateur n'a pas de clé à changer).
    const down = await generate();
    expect(down).toMatchObject({ status: 503, body: { code: 'aiUnavailable' } });
    expect(JSON.stringify(down.body)).not.toContain('panne');
    expect(await usage.used(ALICE, usageDay())).toBe(1);
    failClaude = false;

    expect((await generate()).status).toBe(200);
    const refused = await generate();
    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('quota');
    expect(sent.filter((s) => !s.url.includes('anthropic.com'))).toEqual([]);
  });

  it('limite le nombre de créations, sans empêcher de réenregistrer ou de supprimer', async () => {
    for (const id of ['a', 'b']) expect((await call('PUT', `/api/library/planet/${id}`, { name: id, params: {} })).status).toBe(200);
    const full = await call('PUT', '/api/library/planet/c', { name: 'c', params: {} });
    expect(full.status).toBe(403);
    expect(full.body.code).toBe('libraryFull');
    expect((await call('PUT', '/api/library/planet/a', { name: 'a2', params: {} })).status).toBe(200);
    expect((await call('GET', '/api/session')).body.quota.items).toEqual({ used: 2, limit: 2 });
    await call('DELETE', '/api/library/planet/b');
    expect((await call('PUT', '/api/library/planet/c', { name: 'c', params: {} })).status).toBe(200);
  });
});

describe('service en ligne : prompt de vue', () => {
  it('compte pour un prompt, objets créés compris ; enregistrer un objet créé en coûte un', async () => {
    stubClaude();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-serveur');
    const bea = (method: string, path: string, body?: unknown) => call(method, path, body, 'jeton-bea');
    const used = async () => (await bea('GET', '/api/session')).body.quota.prompts.used;
    const view = await bea('POST', '/api/llm/compose', { prompt: 'deux naines rouges', provider: 'claude', model: MODEL });
    expect(view.status).toBe(200);
    expect(typeof view.body.ticket).toBe('string');
    expect(await used()).toBe(1);

    // Les deux créations de la vue sont payées par son prompt.
    const make = (token = 'jeton-bea') => call('POST', '/api/llm/generate', { type: 'star', prompt: 'a red dwarf', provider: 'claude', model: MODEL, ticket: view.body.ticket }, token);
    const [a, b] = [await make(), await make()];
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await used()).toBe(1);
    // Le ticket est épuisé, et il n'est qu'à Bea : Alice (quota atteint plus haut) ne peut pas s'en servir.
    expect((await make('jeton-alice')).body.code).toBe('quota');

    // Enregistrer une création de la vue coûte un prompt, une seule fois.
    expect((await bea('PUT', '/api/library/star/a', { name: 'A', params: a.body.params })).status).toBe(200);
    expect(await used()).toBe(2);
    expect((await bea('PUT', '/api/library/star/a', { name: 'A', params: a.body.params })).status).toBe(200);
    expect(await used()).toBe(2);
    // Plus de prompt : la seconde reste dans la vue, et pourra être enregistrée demain.
    const refused = await bea('PUT', '/api/library/star/b', { name: 'B', params: b.body.params });
    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe('saveQuota');
    expect((await bea('GET', '/api/library/star')).body.map((e: { id: string }) => e.id)).toEqual(['a']);
  });
});

describe('service en ligne : pannes et requêtes mal formées', () => {
  it('la session reste lisible si le quota ne l’est pas (base indisponible)', async () => {
    const used = vi.spyOn(usage, 'used').mockRejectedValueOnce(new Error('panne'));
    const res = await call('GET', '/api/session');
    used.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body.accounts).toBeTruthy();
    expect(res.body.user).toEqual({ email: 'alice@exemple.fr' });
    expect(res.body.quota).toBeUndefined();
  });

  it('une requête sans corps JSON est refusée proprement (400 ou 404, pas 500)', async () => {
    for (const path of ['/api/llm/generate', '/api/llm/compose']) expect([400, 404]).toContain((await call('POST', path)).status);
    expect((await call('PUT', '/api/library/star/sans-corps')).status).toBeLessThan(500);
  });
});

describe('quota en mémoire', () => {
  it('ne dépasse jamais la limite et repart chaque jour', async () => {
    const u = new MemoryUsage();
    expect(await u.consume('x', '2026-11-04', 1)).toBe(true);
    expect(await u.consume('x', '2026-11-04', 1)).toBe(false);
    expect(await u.consume('x', '2026-11-05', 1)).toBe(true);
    await u.refund('x', '2026-11-04');
    expect(await u.used('x', '2026-11-04')).toBe(0);
    expect(usageDay(new Date('2026-11-04T23:30:00-02:00'))).toBe('2026-11-05');
  });
});
