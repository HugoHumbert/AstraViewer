import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import { createApp, type AppOptions } from '../server/app.ts';
import { FileStore } from '../server/store.ts';
import { MemoryUsage } from '../server/usage.ts';
import { contentSecurityPolicy, originOf } from '../server/security.ts';
import { RateLimiter, Serial } from '../server/rateLimit.ts';
import type { Accounts } from '../server/accounts.ts';

// En-têtes de sécurité, limite de débit par adresse, enregistrements simultanés.
const accounts: Accounts = {
  client: { url: 'https://exemple.supabase.co/', publishableKey: 'sb_publishable_test' },
  async verify(token) {
    return token === 'jeton-alice' ? { id: '11111111-1111-4111-8111-111111111111', email: 'alice@exemple.fr' } : null;
  },
};
const ALICE = { authorization: 'Bearer jeton-alice' };

let dir: string;
const servers: Server[] = [];
/** Lance un serveur (interface compilée factice comprise) ; renvoie son adresse. */
async function start(options: AppOptions = {}, name = `lib-${servers.length}`): Promise<string> {
  process.env.ASTRA_DIST = join(dir, 'dist');
  const server = createApp(new FileStore(join(dir, name)), options).listen(0);
  delete process.env.ASTRA_DIST;
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}
const service = (maxItems = 50) => ({ provider: 'claude' as const, model: 'claude-haiku-5-5', usage: new MemoryUsage(), promptsPerDay: 5, maxItems });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'astra-security-'));
  await mkdir(join(dir, 'dist', 'assets'), { recursive: true });
  await writeFile(join(dir, 'dist', 'index.html'), '<!doctype html><title>AstraViewer</title>');
  await writeFile(join(dir, 'dist', 'assets', 'main-AbC123.js'), 'console.log(1)');
});
afterAll(async () => {
  for (const s of servers) s.close();
  await rm(dir, { recursive: true, force: true });
});

describe('en-têtes de sécurité', () => {
  it('politique de contenu : tout vient du serveur, rien en ligne, aucun cadre', () => {
    const csp = contentSecurityPolicy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("style-src 'self';");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    // Ni script en ligne, ni eval, ni origine générique.
    expect(csp.replace("style-src-attr 'unsafe-inline'", '')).not.toMatch(/unsafe|\*|https:(?!\/\/)/);
  });

  it('origine de Supabase : requêtes et images seulement', () => {
    expect(originOf('https://exemple.supabase.co/auth/v1')).toEqual(['https://exemple.supabase.co']);
    expect(originOf('pas une adresse')).toEqual([]);
    const csp = contentSecurityPolicy(['https://exemple.supabase.co']);
    expect(csp).toContain("connect-src 'self' https://exemple.supabase.co;");
    expect(csp).toContain("img-src 'self' data: blob: https://exemple.supabase.co;");
    expect(csp).toContain("script-src 'self';");
  });

  it('sur toutes les réponses de l’application locale : page, fichier, API, erreur', async () => {
    const base = await start();
    for (const path of ['/', '/assets/main-AbC123.js', '/une/page', '/api/session', '/api/library/inconnu', '/healthz']) {
      const res = await fetch(base + path);
      expect(res.headers.get('content-security-policy'), path).toBe(contentSecurityPolicy());
      expect(res.headers.get('x-content-type-options'), path).toBe('nosniff');
      expect(res.headers.get('x-frame-options'), path).toBe('DENY');
      expect(res.headers.get('referrer-policy'), path).toBe('same-origin');
      expect(res.headers.get('cross-origin-opener-policy'), path).toBe('same-origin');
      expect(res.headers.get('permissions-policy'), path).toContain('camera=()');
      expect(res.headers.get('x-powered-by'), path).toBeNull();
      // HTTP simple sur la machine de l'utilisateur : jamais de HSTS.
      expect(res.headers.get('strict-transport-security'), path).toBeNull();
    }
  });

  it('service en ligne : Supabase autorisé, HTTPS imposé, y compris sur un refus', async () => {
    const base = await start({ accounts, service: service() });
    for (const path of ['/', '/api/session', '/api/library/planet']) {
      const res = await fetch(base + path);
      expect(res.headers.get('content-security-policy'), path).toBe(contentSecurityPolicy(['https://exemple.supabase.co']));
      expect(res.headers.get('strict-transport-security'), path).toBe('max-age=31536000');
    }
    expect((await fetch(base + '/api/library/planet')).status).toBe(401);
  });
});

describe('limite de débit', () => {
  it('compte par clé et par fenêtre, dit combien attendre', () => {
    let now = 1_000_000;
    const limiter = new RateLimiter(3, 60_000, () => now);
    expect([1, 2, 3].map(() => limiter.hit('a'))).toEqual([0, 0, 0]);
    expect(limiter.hit('a')).toBe(60);
    expect(limiter.hit('b')).toBe(0);
    now += 45_500;
    expect(limiter.hit('a')).toBe(15);
    now += 14_500;
    expect(limiter.hit('a')).toBe(0);
  });

  it('oublie les adresses qui ne reviennent pas', () => {
    let now = 0;
    const limiter = new RateLimiter(3, 60_000, () => now);
    for (let i = 0; i < 100; i++) limiter.hit(`adresse-${i}`);
    expect(limiter.size).toBe(100);
    now = 61_000;
    limiter.hit('nouvelle');
    expect(limiter.size).toBe(1);
  });

  it('service en ligne : 429 au-delà, avec le délai ; l’interface et /healthz restent servis', async () => {
    const base = await start({ accounts, service: service(), rateLimit: 5 });
    for (let i = 0; i < 5; i++) expect((await fetch(base + '/api/session')).status).toBe(200);
    const res = await fetch(base + '/api/session');
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await res.json()).code).toBe('tooManyRequests');
    // Refusé avant la vérification du jeton et la lecture du corps.
    expect((await fetch(base + '/api/library/planet', { headers: ALICE })).status).toBe(429);
    expect((await fetch(base + '/')).status).toBe(200);
    expect((await fetch(base + '/healthz')).status).toBe(200);
  });

  it('0 l’enlève ; jamais de limite dans l’application locale', async () => {
    for (const base of [await start({ accounts, service: service(), rateLimit: 0 }), await start({ rateLimit: 2 })]) {
      for (let i = 0; i < 8; i++) expect((await fetch(base + '/api/session')).status).toBe(200);
    }
  });
});

describe('enregistrements simultanés', () => {
  it('une clé à la fois, les autres en parallèle, même après un échec', async () => {
    const serial = new Serial();
    const log: string[] = [];
    const task = (name: string, ms: number, fails = false) => async () => {
      log.push(`${name}+`);
      await new Promise((r) => setTimeout(r, ms));
      log.push(`${name}-`);
      if (fails) throw new Error(name);
      return name;
    };
    const results = await Promise.allSettled([serial.run('a', task('a1', 30, true)), serial.run('a', task('a2', 5)), serial.run('b', task('b1', 10))]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    // a2 attend la fin de a1 ; b1 n'attend personne.
    expect(log.indexOf('a2+')).toBeGreaterThan(log.indexOf('a1-'));
    expect(log.indexOf('b1-')).toBeLessThan(log.indexOf('a1-'));
    await new Promise((r) => setTimeout(r, 0));
    expect(serial.size).toBe(0);
  });

  it('la limite de créations tient face à des envois simultanés', async () => {
    const base = await start({ accounts, service: service(3) });
    const put = (id: string) => fetch(`${base}/api/library/planet/${id}`, { method: 'PUT', headers: { ...ALICE, 'content-type': 'application/json' }, body: JSON.stringify({ name: id, params: {} }) });
    const statuses = (await Promise.all(Array.from({ length: 10 }, (_, i) => put(`p${i}`)))).map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(3);
    expect(statuses.filter((s) => s === 403)).toHaveLength(7);
    const list = await (await fetch(`${base}/api/library/planet`, { headers: ALICE })).json();
    expect(list).toHaveLength(3);
  });
});
