import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { createApp } from '../server/app.ts';
import { SupabaseAccounts } from '../server/accounts.ts';
import { SupabaseStore } from '../server/supabaseStore.ts';
import { SupabaseUsage } from '../server/usage.ts';
import { SupabaseViewCredits } from '../server/viewCredits.ts';
import { checkViewCredits } from './viewCredits.contract.ts';
import { SupabaseBetaInvites } from '../server/beta.ts';

/**
 * Essai contre le vrai projet Supabase de `.env` (projet d'essai, jamais celui en ligne) :
 * `npm run test:supabase`. Deux comptes jetables sont créés puis supprimés avec leurs créations.
 */
if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
// Seulement par `npm run test:supabase` : `npm test` ne touche jamais au réseau.
const live = env.npm_lifecycle_event === 'test:supabase' && !!env.SUPABASE_URL && !!env.SUPABASE_PUBLISHABLE_KEY && !!env.SUPABASE_SECRET_KEY;

// PNG d'un pixel.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

describe.runIf(live)('Supabase (projet d’essai)', () => {
  // Le corps d'un `describe` sauté est quand même lu (sans .env, sur GitHub) : adresse factice, jamais appelée.
  const url = env.SUPABASE_URL ?? 'http://127.0.0.1:9';
  const admin = createClient(url, env.SUPABASE_SECRET_KEY ?? 'absente', { auth: { persistSession: false, autoRefreshToken: false } });
  const users: { id: string; token: string }[] = [];
  const invites = new SupabaseBetaInvites(url, env.SUPABASE_SECRET_KEY ?? 'absente');
  /** Adresses jetables mises sur la liste de la bêta (comme un vrai invité), retirées à la fin. */
  const invited: string[] = [];
  const testEmail = () => `astra-test-${randomBytes(6).toString('hex')}@example.com`;
  let server: Server;
  let base: string;

  async function account() {
    const email = testEmail();
    await invites.add(email, 'test:supabase');
    invited.push(email);
    const password = randomBytes(18).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    const client = createClient(url, env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    const user = { id: created.data.user.id, token: signed.data.session!.access_token };
    users.push(user);
    return user;
  }

  async function call(method: string, path: string, token?: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (body) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  beforeAll(async () => {
    const store = new SupabaseStore(url, env.SUPABASE_SECRET_KEY!);
    server = createApp(store, { accounts: new SupabaseAccounts(url, env.SUPABASE_PUBLISHABLE_KEY!, env.SUPABASE_SECRET_KEY!) }).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(async () => {
    server?.close();
    // Les créations partent avec le compte (`on delete cascade`) ; les vignettes, à la main.
    for (const u of users) {
      const files = await admin.storage.from('thumbnails').list(`${u.id}/planet`);
      if (files.data?.length) await admin.storage.from('thumbnails').remove(files.data.map((f) => `${u.id}/planet/${f.name}`));
      await admin.auth.admin.deleteUser(u.id);
    }
    for (const e of invited) await invites.remove(e);
  });

  it('vérifie les vrais jetons', async () => {
    const alice = await account();
    const accounts = new SupabaseAccounts(url, env.SUPABASE_PUBLISHABLE_KEY!);
    expect((await accounts.verify(alice.token))?.id).toBe(alice.id);
    expect(await accounts.verify(alice.token.slice(0, -4) + 'AAAA')).toBeNull();
    // La clé publique n'est pas une session.
    expect(await accounts.verify(env.SUPABASE_PUBLISHABLE_KEY!)).toBeNull();
  });

  it('enregistre, liste avec vignette, relit, cloisonne et supprime', async () => {
    const alice = users[0] ?? (await account());
    const bob = await account();
    const thumbnail = `data:image/png;base64,${PNG.toString('base64')}`;
    const saved = await call('PUT', '/api/library/planet/essai', alice.token, { name: 'Essai', params: { seed: 7 }, thumbnail });
    expect(saved.status).toBe(200);

    const list = await call('GET', '/api/library/planet', alice.token);
    expect(list.body.map((e: { id: string }) => e.id)).toEqual(['essai']);
    // Lien signé vers le stockage : la vignette se lit sans session.
    const thumb = await fetch(list.body[0].thumb);
    expect(thumb.status).toBe(200);
    expect(Buffer.from(await thumb.arrayBuffer()).equals(PNG)).toBe(true);

    const item = await call('GET', '/api/library/planet/essai', alice.token);
    expect(item.body.params.seed).toBe(7);
    expect(item.body.createdAt).toBe(saved.body.createdAt);

    // Réenregistrer sans vignette garde la vignette et la date de création.
    const again = await call('PUT', '/api/library/planet/essai', alice.token, { name: 'Essai 2', params: { seed: 8 } });
    expect(again.body.createdAt).toBe(saved.body.createdAt);
    expect((await call('GET', '/api/library/planet', alice.token)).body[0].thumb).toBeTruthy();

    expect((await call('GET', '/api/library/planet', bob.token)).body).toEqual([]);
    expect((await call('GET', '/api/library/planet/essai', bob.token)).status).toBe(404);

    expect((await call('DELETE', '/api/library/planet/essai', alice.token)).status).toBe(200);
    expect((await call('GET', '/api/library/planet', alice.token)).body).toEqual([]);
  });

  it('supprime un compte avec ses créations et ses vignettes', async () => {
    const dave = await account();
    const thumbnail = `data:image/png;base64,${PNG.toString('base64')}`;
    for (const [type, id] of [['planet', 'a'], ['planet', 'b'], ['star', 'c']]) {
      expect((await call('PUT', `/api/library/${type}/${id}`, dave.token, { name: id, params: {}, thumbnail })).status).toBe(200);
    }
    expect((await call('DELETE', '/api/account', dave.token)).status).toBe(200);
    expect((await admin.auth.admin.getUserById(dave.id)).data.user).toBeNull();
    for (const type of ['planet', 'star']) expect((await admin.storage.from('thumbnails').list(`${dave.id}/${type}`)).data).toEqual([]);
    expect((await admin.from('items').select('id').eq('user_id', dave.id)).data).toEqual([]);
    // Son jeton, vérifié par sa signature, reste lisible jusqu'à son expiration (une heure au plus ; le
    // navigateur l'oublie aussitôt) : il ne permet plus de rien enregistrer (le compte n'existe plus en base).
    expect((await call('PUT', '/api/library/planet/z', dave.token, { name: 'z', params: {} })).status).toBe(500);
    expect((await admin.from('items').select('id').eq('user_id', dave.id)).data).toEqual([]);
    users.splice(users.indexOf(dave), 1);
  });

  it('compte les prompts du jour sans dépasser la limite, même en même temps', async () => {
    const carol = await account();
    const usage = new SupabaseUsage(url, env.SUPABASE_SECRET_KEY!);
    const day = '2026-01-01';
    const granted = await Promise.all(Array.from({ length: 5 }, () => usage.consume(carol.id, day, 3)));
    expect(granted.filter(Boolean)).toHaveLength(3);
    expect(await usage.used(carol.id, day)).toBe(3);
    await usage.refund(carol.id, day);
    expect(await usage.used(carol.id, day)).toBe(2);
    expect(await usage.consume(carol.id, day, 0)).toBe(false);
    // Ni la table ni les fonctions ne sont atteignables avec la clé publique, même connecté.
    const client = createClient(url, env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { authorization: `Bearer ${carol.token}` } },
    });
    expect((await client.rpc('consume_prompt', { p_user: carol.id, p_day: day, p_limit: 100 })).error).not.toBeNull();
    expect((await client.rpc('refund_prompt', { p_user: carol.id, p_day: day })).error).not.toBeNull();
    const read = await client.from('prompt_usage').select('prompts');
    expect(read.error !== null || read.data?.length === 0).toBe(true);
    expect(await usage.used(carol.id, day)).toBe(2);
  });
  it('tickets des prompts de vue : même comportement qu’en mémoire, fermés à la clé publique', async () => {
    const [dora, eve] = [await account(), await account()];
    const credits = new SupabaseViewCredits(url, env.SUPABASE_SECRET_KEY!);
    await checkViewCredits(credits, dora.id, eve.id);
    const ticket = (await credits.grant(dora.id, 5))!;
    const client = createClient(url, env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { authorization: `Bearer ${dora.token}` } },
    });
    expect((await client.rpc('grant_view_ticket', { p_ticket: 'a'.repeat(32), p_user: dora.id, p_calls: 100, p_seconds: 900 })).error).not.toBeNull();
    expect((await client.rpc('take_view_ticket', { p_ticket: ticket, p_user: dora.id })).error).not.toBeNull();
    expect((await client.rpc('claim_view_creation', { p_user: dora.id, p_fingerprint: 'x' })).error).not.toBeNull();
    for (const table of ['view_tickets', 'view_creations']) {
      const read = await client.from(table).select('*');
      expect(read.error !== null || read.data?.length === 0).toBe(true);
    }
    // Le ticket n'a pas bougé.
    const left = await Promise.all(Array.from({ length: 6 }, () => credits.take(dora.id, ticket)));
    expect(left.filter(Boolean)).toHaveLength(5);
  });
  it('bêta : liste fermée à la clé publique ; le crochet refuse une adresse non invitée, sans e-mail', async () => {
    const outsider = testEmail();
    const client = createClient(url, env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const read = await client.from('beta_invites').select('*');
    expect(read.error !== null || read.data?.length === 0).toBe(true);
    expect((await client.from('beta_invites').insert({ email: outsider })).error).not.toBeNull();
    expect(await invites.has(outsider)).toBe(false);
    // Lien de connexion créé par l'administration (aucun e-mail) : même chemin que la connexion par code,
    // refusé par le crochet s'il est activé (Authentication > Hooks). `admin.createUser`, lui, passe outre.
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: outsider });
    if (link.data?.user) await admin.auth.admin.deleteUser(link.data.user.id);
    expect(link.error?.message ?? 'accepté', 'crochet « Before User Created » non activé (hook_beta_invite)').toContain('notInvited');
    // Connexion par code : refusée de même, avant tout envoi (sinon un e-mail partirait vers example.com).
    const otp = await client.auth.signInWithOtp({ email: outsider, options: { shouldCreateUser: true } });
    expect(otp.error?.message).toContain('notInvited');
    // Demande notée malgré le refus (le crochet écrit avant de refuser), invisible à la clé publique ;
    // inviter la retire des demandes.
    const pending = (await invites.requests()).find((r) => r.email === outsider);
    expect(pending?.attempts).toBeGreaterThanOrEqual(2);
    expect((await client.from('beta_requests').select('*')).data ?? []).toEqual([]);
    await invites.add(outsider, 'essai');
    expect((await invites.requests()).some((r) => r.email === outsider)).toBe(false);
    await invites.remove(outsider);
  });
});
