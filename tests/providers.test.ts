import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import { DemoInvites } from '../server/demo.ts';
import { hostedSchema } from '../server/hostedSchema.ts';
import { forgetKeys } from '../server/aiKeys.ts';
import { keepMissing } from '../server/llm.ts';
import { existsSync, readFileSync } from 'node:fs';
import { defaults, jsonSchema } from '../shared/spec.ts';
import { encodePoints } from '../shared/paint.ts';
import { planetSpec } from '../shared/planet.ts';

const realFetch = globalThis.fetch;

/** Parcourt un schéma et rend chaque sous-objet. */
function walk(s: unknown, fn: (o: Record<string, unknown>) => void) {
  if (Array.isArray(s)) return s.forEach((x) => walk(x, fn));
  if (!s || typeof s !== 'object') return;
  fn(s as Record<string, unknown>);
  for (const v of Object.values(s)) walk(v, fn);
}

describe('schéma pour les IA hébergées', () => {
  it('retire les bornes, les décrit, et rend chaque objet strict', () => {
    const out = hostedSchema(jsonSchema(planetSpec));
    walk(out, (o) => {
      // Mots-clés vérifiés sur les nœuds du schéma seulement (pas sur `properties`, où ce sont des noms de champs).
      if (typeof o.type === 'string') for (const k of ['minimum', 'maximum', 'pattern', 'maxItems']) expect(o).not.toHaveProperty(k);
      if (o.type === 'object' && o.properties) {
        expect(o.additionalProperties).toBe(false);
        expect(o.required).toEqual(Object.keys(o.properties as object));
      }
    });
    expect((out as any).properties.radiusKm.description).toMatch(/\(range \d+ to \d+\)$/);
  });

  it('garde les propriétés qui portent le nom d’un mot-clé', () => {
    const out = hostedSchema({ type: 'object', properties: { type: { type: 'string', enum: ['a'] }, x: { type: 'number', minimum: -1, maximum: 1 } } }) as any;
    expect(out.properties.type).toEqual({ type: 'string', enum: ['a'] });
    expect(out.properties.x).toEqual({ type: 'number', description: '(range -1 to 1)' });
  });
});

describe('Claude et ChatGPT (réponses simulées)', () => {
  let dir: string;
  let server: Server;
  let base: string;
  let demoServer: Server;
  let demoBase: string;
  let guest: string;

  /** Requêtes parties vers l'extérieur, et réponse simulée pour chaque service. */
  let sent: { url: string; headers: Headers; body: any }[] = [];
  let reply: (url: string) => Response;
  const planet = { name: 'Ardent', params: { kind: 'gas', seed: 42 } };

  function stubFetch() {
    sent = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen3:8b' }] }));
      if (url.endsWith('/api/chat')) return new Response(JSON.stringify({ message: { content: JSON.stringify(planet) } }));
      sent.push({ url, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : null });
      return reply(url);
    }));
  }
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  const claudeMessage = (content: unknown[], stop_reason = 'end_turn') =>
    json({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason, stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 300 } });
  const openaiResponse = (content: unknown[], status = 'completed') =>
    json({
      id: 'resp_1', object: 'response', created_at: 0, status, model: 'gpt-5.5',
      output: [{ type: 'message', id: 'm_1', role: 'assistant', status: 'completed', content }],
      usage: { input_tokens: 1200, output_tokens: 300, total_tokens: 1500 },
    });

  async function call(b: string, method: string, path: string, body?: unknown, cookie?: string) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    const res = await realFetch(b + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  }
  const generate = (provider: string, model: string, b = base, cookie?: string) =>
    call(b, 'POST', '/api/llm/generate', { type: 'planet', prompt: 'une géante gazeuse', provider, model }, cookie);

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'astra-providers-'));
    // Jamais le vrai fichier de clés de la machine.
    process.env.ASTRA_KEYS_FILE = join(dir, 'keys.json');
    server = createApp(new FileStore(join(dir, 'library'))).listen(0);
    const invites = new DemoInvites(join(dir, 'demo'));
    guest = `astra_demo=${invites.create({ name: 'Invité' }).token}`;
    demoServer = createApp(new FileStore(join(dir, 'library')), { demo: invites }).listen(0);
    await Promise.all([server, demoServer].map((s) => new Promise((r) => s.once('listening', r))));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    demoBase = `http://127.0.0.1:${(demoServer.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    server.close();
    demoServer.close();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await rm(join(dir, 'keys.json'), { force: true });
    forgetKeys();
  });

  it('sans clé : listés mais indisponibles ; avec clé : leurs modèles', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    let st = (await call(base, 'GET', '/api/llm/status')).body.providers;
    expect(st.map((p: any) => [p.id, p.available, p.reason])).toEqual([['ollama', true, undefined], ['claude', false, 'noKey'], ['openai', false, 'noKey']]);
    expect((await generate('claude', 'claude-opus-5-5')).body.code).toBe('noKey');

    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    st = (await call(base, 'GET', '/api/llm/status')).body.providers;
    expect(st[1]).toMatchObject({ available: true, defaultModel: 'claude-opus-5-5' });
    expect(st[2]).toMatchObject({ available: true, defaultModel: 'gpt-5.5' });
    // Le statut ne coûte rien : aucun appel aux services payants.
    expect(sent).toEqual([]);
    // La clé ne sort jamais vers le navigateur.
    expect(JSON.stringify(st)).not.toContain('sk-test');
  });

  it("retouches peintes : jamais envoyées à l'IA, gardées dans la réponse", async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    reply = () => claudeMessage([{ type: 'text', text: JSON.stringify({ name: 'Ardent', params: { kind: 'terrestrial' }, moons: { action: 'keep', list: [] } }) }]);
    const points = encodePoints([{ lat: 0.1, lon: 0.2 }, { lat: 0.12, lon: 0.25 }]);
    const paint = { strokes: [{ layer: 'cities', erase: false, size: 0.05, strength: 1, points }], base: {}, hidden: [] };
    const current = { name: 'Terre', params: { ...defaults(planetSpec), paint } };
    const r = await call(base, 'POST', '/api/llm/generate', { type: 'planet', prompt: 'plus de nuages', provider: 'claude', model: 'claude-haiku-5-5', current });
    expect(r.status).toBe(200);
    expect(r.body.params.paint).toEqual(paint);
    expect(JSON.stringify(sent[0].body)).not.toContain(points);
    expect(JSON.stringify(sent[0].body)).not.toContain('"paint"');
  });

  it('Claude : sortie JSON imposée, repli en cas de refus, pas de température', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    reply = () => claudeMessage([{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: JSON.stringify(planet) }]);
    const r = await generate('claude', 'claude-sonnet-5-5');
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Ardent');
    expect(r.body.params.kind).toBe('gas');

    const req = sent[0];
    expect(req.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // Kit Anthropic 1.x : la clé part dans `Authorization: Bearer`.
    expect(req.headers.get('authorization')).toBe('Bearer sk-test');
    expect(req.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(req.body.model).toBe('claude-sonnet-5-5');
    expect(req.body.fallbacks).toBe('default');
    expect(req.body.output_config.format.type).toBe('json_schema');
    expect(JSON.stringify(req.body.output_config.format.schema)).not.toContain('"minimum"');
    expect(req.body).not.toHaveProperty('temperature');
    expect(req.body.system).toContain('planet');
  });

  it('Claude : schéma trop gros pour la grammaire → appel d’outil imposé, retenu pour ce schéma', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    const star = { name: 'Véga', params: { temperature: 9000 } };
    reply = () => {
      const body = sent.at(-1)!.body;
      if (body.output_config.format) return json({ type: 'error', error: { type: 'invalid_request_error', message: 'The compiled grammar is too large, which would cause performance issues.' } }, 400);
      return claudeMessage([{ type: 'tool_use', id: 'tu_1', name: 'answer', input: star }], 'tool_use');
    };
    // Une étoile (pas la planète) : le schéma retenu ne doit pas changer les autres tests.
    const ask = () => call(base, 'POST', '/api/llm/generate', { type: 'star', prompt: 'une étoile blanche', provider: 'claude', model: 'claude-haiku-5-5' });
    const r = await ask();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: 'Véga', params: { temperature: 9000 } });
    expect(sent).toHaveLength(2);
    expect(sent[1].body.tool_choice).toEqual({ type: 'auto' });
    expect(sent[1].body.system).toContain('"answer" tool');
    expect(sent[1].body.tools[0].input_schema.type).toBe('object');
    expect(sent[1].body.output_config).toEqual({ effort: 'medium' });
    // Ensuite, directement par l'outil : plus d'appel refusé.
    sent = [];
    expect((await ask()).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].body.tool_choice).toBeTruthy();
  });

  it('Claude : refus, clé refusée et quota traduits en causes connues', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    reply = () => claudeMessage([], 'refusal');
    expect(await generate('claude', 'claude-opus-5-5')).toMatchObject({ status: 422, body: { code: 'refused' } });
    reply = () => json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
    const bad = await generate('claude', 'claude-opus-5-5');
    expect(bad).toMatchObject({ status: 502, body: { code: 'providerAuth' } });
    expect(bad.body.error).not.toContain('sk-test');
    reply = () => json({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, 429);
    expect(await generate('claude', 'claude-opus-5-5')).toMatchObject({ status: 429, body: { code: 'providerRateLimit' } });
  });

  it('ChatGPT : API Responses, schéma strict', async () => {
    stubFetch();
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    reply = () => openaiResponse([{ type: 'output_text', text: JSON.stringify(planet), annotations: [] }]);
    const r = await generate('openai', 'gpt-5-mini');
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Ardent');

    const req = sent[0];
    expect(req.url).toBe('https://api.openai.com/v1/responses');
    expect(req.headers.get('authorization')).toBe('Bearer sk-test');
    expect(req.body.model).toBe('gpt-5-mini');
    expect(req.body.text.format).toMatchObject({ type: 'json_schema', strict: true, name: 'astraviewer' });
    expect(req.body.instructions).toContain('planet');
    expect(req.body).not.toHaveProperty('temperature');

    reply = () => openaiResponse([{ type: 'refusal', refusal: 'no' }]);
    expect(await generate('openai', 'gpt-5-mini')).toMatchObject({ status: 422, body: { code: 'refused' } });
  });

  it('vues : la composition passe aussi par le fournisseur choisi', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    const view = { name: 'Vue', skybox: { libraryId: '', keep: true, description: '', edit: '' }, elements: [], lightFrom: -1, camera: { fov: 40 }, light: { azimuth: 30, elevation: 10 } };
    reply = () => claudeMessage([{ type: 'text', text: JSON.stringify(view) }]);
    const r = await call(base, 'POST', '/api/llm/compose', { prompt: 'une vue vide', provider: 'claude', model: 'claude-opus-5-5' });
    expect(r.status).toBe(200);
    expect(sent[0].body.output_config.format.schema.properties.elements.type).toBe('array');
  });

  it('clé saisie dans l’interface : vérifiée, gardée sur le serveur, seule sa fin est renvoyée', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    const key = 'sk-ant-api03-abcdefghijklmnop-WXYZ';
    expect((await call(base, 'GET', '/api/settings/keys')).body).toEqual({ claude: { source: null, hint: null }, openai: { source: null, hint: null } });

    // Clé refusée par le fournisseur : rien n'est enregistré.
    reply = () => json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
    expect(await call(base, 'PUT', '/api/settings/keys/claude', { key })).toMatchObject({ status: 502, body: { code: 'providerAuth' } });
    expect(existsSync(join(dir, 'keys.json'))).toBe(false);
    expect((await call(base, 'PUT', '/api/settings/keys/claude', { key: 'trop court' })).body.code).toBe('keyInvalid');

    // Clé acceptée : vérifiée par la liste des modèles (gratuite), puis utilisée pour les prompts.
    reply = (url) => (url.includes('/v1/models') ? json({ data: [], has_more: false, first_id: null, last_id: null }) : claudeMessage([{ type: 'text', text: JSON.stringify(planet) }]));
    const saved = await call(base, 'PUT', '/api/settings/keys/claude', { key });
    expect(saved).toEqual({ status: 200, body: { source: 'app', hint: '…WXYZ' } });
    expect(sent.at(-1)!.url).toMatch(/\/v1\/models/);
    expect(JSON.parse(readFileSync(join(dir, 'keys.json'), 'utf8')).claude).toBe(key);
    const listed = await call(base, 'GET', '/api/settings/keys');
    expect(JSON.stringify(listed.body)).not.toContain('abcdef');
    expect((await call(base, 'GET', '/api/llm/status')).body.providers[1].available).toBe(true);
    expect((await generate('claude', 'claude-opus-5-5')).status).toBe(200);
    expect(sent.at(-1)!.headers.get('authorization')).toBe(`Bearer ${key}`);

    // Une clé du .env l'emporte et ne se modifie pas depuis l'interface.
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-from-env-0123456789-ENVK');
    expect((await call(base, 'GET', '/api/settings/keys')).body.claude).toEqual({ source: 'env', hint: '…ENVK' });
    expect((await call(base, 'DELETE', '/api/settings/keys/claude')).body.code).toBe('keyFromEnv');
    vi.stubEnv('ANTHROPIC_API_KEY', '');

    expect((await call(base, 'DELETE', '/api/settings/keys/claude')).body).toEqual({ source: null, hint: null });
    expect((await call(base, 'GET', '/api/llm/status')).body.providers[1].available).toBe(false);
    expect((await call(base, 'PUT', '/api/settings/keys/mistral', { key })).status).toBe(404);
  });

  it('en démo : jamais les IA payantes de l’hôte', async () => {
    stubFetch();
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    reply = () => claudeMessage([{ type: 'text', text: JSON.stringify(planet) }]);
    const st = (await call(demoBase, 'GET', '/api/llm/status', undefined, guest)).body.providers;
    expect(st.map((p: any) => p.id)).toEqual(['ollama']);
    expect((await generate('claude', 'claude-opus-5-5', demoBase, guest)).status).toBe(200);
    expect(sent).toEqual([]); // passé par Ollama
    // Ni lecture ni modification des clés par un invité.
    expect((await call(demoBase, 'GET', '/api/settings/keys', undefined, guest)).status).toBe(403);
    expect((await call(demoBase, 'PUT', '/api/settings/keys/claude', { key: 'sk-ant-api03-abcdefghijklmnop-WXYZ' }, guest)).status).toBe(403);
  });
});

describe('réponse incomplète du modèle', () => {
  it('un champ oublié garde la valeur de la fiche actuelle, à toute profondeur', () => {
    const current = { seed: 7, ocean: { level: 0.4, color: '#123456' }, rings: { enabled: true }, moons: [{ name: 'I' }] };
    const answer = { ocean: { level: 0.8 }, rings: { enabled: false } };
    expect(keepMissing(answer, current)).toEqual({ seed: 7, ocean: { level: 0.8, color: '#123456' }, rings: { enabled: false }, moons: [{ name: 'I' }] });
    // Une réponse absente ou qui n'est pas un objet : la fiche actuelle, ou la réponse telle quelle.
    expect(keepMissing(undefined, current)).toEqual(current);
    expect(keepMissing({ seed: 9 }, { seed: 7 })).toEqual({ seed: 9 });
  });
});
