import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitize } from '../shared/spec.ts';
import { specs, type ComposeRequest, type ComposeResponse, type GenerateRequest, type LibraryEntry, type LibraryItem, type SessionInfo } from '../shared/registry.ts';
import { generate, llmStatus, ollamaPull, RECOMMENDED_MODEL } from './llm.ts';
import { composeView, type Catalog } from './compose.ts';
import { VIEW_ELEMENT_TYPES } from '../shared/view.ts';
import { LOCAL_USER, type LibraryStore } from './store.ts';
import { AiQueue } from './queue.ts';
import { HOSTED_PROVIDERS, keyInfo, setKey, type HostedProvider } from './aiKeys.ts';
import { claudeCheckKey } from './claude.ts';
import { openaiCheckKey } from './openai.ts';
import type { DemoInvites, Invite } from './demo.ts';
import type { LibraryFolder } from './libraryFolder.ts';
import type { Accounts, AccountUser } from './accounts.ts';
import { usageDay, type PromptUsage } from './usage.ts';
import { ViewCredits } from './viewCredits.ts';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

function checkType(type: string) {
  if (!specs[type]) throw Object.assign(new Error(`Type inconnu : ${type}`), { status: 404 });
}
function checkId(id: string) {
  if (!ID.test(id)) throw Object.assign(new Error(`Identifiant invalide : ${id}`), { status: 400 });
}
const fail = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

/** Longueur maximale d'un prompt (au-delà, ce n'est plus une demande mais un document). */
export const MAX_PROMPT = 2000;
function checkPrompt(prompt: unknown) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw Object.assign(new Error('Prompt vide'), { status: 400 });
  if (prompt.length > MAX_PROMPT) throw fail(400, 'promptTooLong', `Prompt trop long (${MAX_PROMPT} caractères au plus)`);
}

export const DEMO_COOKIE = 'astra_demo';
/** Objets enregistrés par un invité, tous types confondus. */
const DEMO_MAX_OBJECTS = 200;

function cookie(req: express.Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export interface AppOptions {
  /**
   * Identifie l'utilisateur d'une requête. Sans comptes : toujours l'utilisateur local.
   * Avec les comptes, ce sera la session authentifiée (et une erreur 401 si absente).
   */
  userOf?: (req: express.Request) => string;
  /**
   * Mode démo : l'application est ouverte à des invités (lien `/join/<jeton>`), chacun avec sa
   * bibliothèque et un quota d'appels à l'IA. Sans invitation valide, l'API répond 401.
   */
  demo?: DemoInvites;
  /** File d'attente des appels à l'IA locale (une demande à la fois par défaut). */
  queue?: AiQueue;
  /** Dossier de la bibliothèque modifiable depuis l'interface (application locale seulement). */
  libraryFolder?: LibraryFolder;
  /**
   * Service en ligne : chaque requête porte le jeton de session d'un compte (`Authorization: Bearer`),
   * sinon l'API répond 401 (`signIn`). Rien de ce qui touche à la machine du serveur (clés,
   * installation de modèles, dossier) n'est permis.
   */
  accounts?: Accounts;
  /**
   * Service en ligne : IA fournie (fournisseur et modèle imposés, clé du serveur) et quotas par compte
   * (prompts par jour, créations enregistrées). Va avec `accounts`.
   */
  service?: ServiceOptions;
}

export interface ServiceOptions {
  provider: HostedProvider;
  model: string;
  usage: PromptUsage;
  promptsPerDay: number;
  maxItems: number;
}

export function createApp(store: LibraryStore, options: AppOptions = {}) {
  const { demo, accounts, service } = options;
  /** Application sur la machine de son utilisateur (ni démo, ni service en ligne). */
  const local = !demo && !accounts;
  const queue = options.queue ?? new AiQueue();
  const app = express();
  // En démo, une fiche et sa vignette suffisent : pas de quoi remplir le disque de l'hôte.
  app.use(express.json({ limit: demo ? '2mb' : '20mb' }));

  // ---------------------------------------------------------------- mode démo
  const guests = new WeakMap<express.Request, Invite>();
  const guestOf = (req: express.Request) => guests.get(req);
  const members = new WeakMap<express.Request, AccountUser>();
  const userOf = demo
    ? (req: express.Request) => guestOf(req)!.id
    : accounts
      ? (req: express.Request) => members.get(req)!.id
      : (options.userOf ?? (() => LOCAL_USER));

  // ---------------------------------------------------------------- service en ligne
  if (accounts) {
    app.use('/api', async (req, _res, next) => {
      const auth = req.headers.authorization ?? '';
      const user = auth.startsWith('Bearer ') ? await accounts.verify(auth.slice(7).trim()) : null;
      if (user) members.set(req, user);
      else if (req.path !== '/session') throw fail(401, 'signIn', 'Connexion requise');
      next();
    });
  }

  if (demo) {
    // Derrière le tunnel (cloudflared, en local), `req.secure` suit l'en-tête X-Forwarded-Proto.
    app.set('trust proxy', 'loopback');

    // Lien d'invitation : le jeton devient un cookie de session, puis retour à l'application.
    app.get('/join/:token', (req, res) => {
      const { status, invite } = demo.check(req.params.token);
      if (!invite) return res.redirect(`/?invite=${status}`);
      res.cookie(DEMO_COOKIE, req.params.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.secure,
        path: '/',
        expires: new Date(invite.expiresAt),
      });
      res.redirect('/');
    });

    app.use('/api', (req, _res, next) => {
      const { invite } = demo.check(cookie(req, DEMO_COOKIE));
      if (invite) guests.set(req, invite);
      else if (req.path !== '/session') throw fail(401, 'invite', 'Invitation requise');
      next();
    });
  }

  app.get('/api/session', async (req, res) => {
    const invite = guestOf(req);
    const info: SessionInfo = { demo: !!demo };
    if (demo && invite) info.guest = { name: invite.name, expiresAt: invite.expiresAt, prompts: demo.quota(invite) };
    if (accounts) {
      info.accounts = accounts.client;
      const member = members.get(req);
      if (member) info.user = { email: member.email };
      if (member && service) {
        info.quota = {
          prompts: { used: await service.usage.used(member.id, usageDay()), limit: service.promptsPerDay },
          items: { used: await store.count(member.id, Object.keys(specs)), limit: service.maxItems },
        };
      }
    }
    res.json(info);
  });

  /**
   * Appel à l'IA : quota de l'invité ou du compte (rendu si l'appel échoue), puis file d'attente pour l'IA locale
   * (une seule carte graphique) ; Claude et ChatGPT tournent chez leur fournisseur, sans file.
   */
  async function withAi<T>(req: express.Request, provider: string, fn: () => Promise<T>, paid = false): Promise<T> {
    const invite = guestOf(req);
    if (demo && invite && !demo.consume(invite)) {
      throw fail(429, 'quota', "Quota d'appels à l'IA atteint pour aujourd'hui");
    }
    // Jour pris au début : un appel à cheval sur minuit rend son prompt au bon jour. `paid` : déjà
    // payé par le prompt de la vue (ticket).
    const member = service && !paid ? members.get(req) : undefined;
    const day = usageDay();
    if (service && member && !(await service.usage.consume(member.id, day, service.promptsPerDay))) {
      throw fail(429, 'quota', "Quota de prompts atteint pour aujourd'hui");
    }
    try {
      return await (provider === 'ollama' ? queue.run(fn) : fn());
    } catch (e) {
      if (demo && invite) demo.refund(invite);
      if (service && member) await service.usage.refund(member.id, day).catch(() => {});
      throw e;
    }
  }

  /**
   * En démo, un seul modèle : l'Ollama de l'hôte, avec son modèle par défaut (les invités ne lancent
   * pas les plus lents, et ne dépensent pas les crédits Claude ou OpenAI de l'hôte).
   */
  async function demoModel(): Promise<string> {
    const ollama = (await llmStatus()).providers.find((p) => p.id === 'ollama');
    if (!ollama?.defaultModel) throw fail(503, 'aiOffline', "L'IA de la démo est indisponible");
    return ollama.defaultModel;
  }

  /** Service en ligne : un prompt de vue paie les objets qu'il crée (voir `ViewCredits`). */
  const credits = new ViewCredits();

  /** Service en ligne : l'IA fournie, quel que soit le choix envoyé par le navigateur. */
  function forceAi(body: { provider: string; model: string }) {
    if (service) Object.assign(body, { provider: service.provider, model: service.model });
  }

  // Les erreurs des routes async remontent au gestionnaire d'erreurs (Express 5).
  app.get('/api/llm/status', async (_req, res) => {
    const status = await llmStatus();
    if (demo) {
      status.providers = status.providers.filter((p) => p.id === 'ollama');
      for (const p of status.providers) {
        if (p.defaultModel) p.models = [p.defaultModel];
        // Pas d'installation de modèle par un invité.
        delete p.install;
        delete p.error;
      }
    }
    if (service) {
      // L'IA fournie, seule, avec son seul modèle ; rien sur les clés (celle du serveur ne regarde personne).
      status.providers = status.providers.filter((p) => p.id === service.provider);
      for (const p of status.providers) {
        p.models = p.available ? [service.model] : [];
        p.defaultModel = p.available ? service.model : null;
        delete p.reason;
        delete p.install;
        delete p.error;
      }
    }
    res.json(status);
  });

  // ---------------------------------------------------------------- clés des IA hébergées
  // Saisies dans l'interface, gardées sur le serveur ; on ne renvoie que leur fin. Pas en démo :
  // les invités n'ont pas à toucher aux clés de l'hôte.
  const checkKey: Record<HostedProvider, (key: string) => Promise<void>> = { claude: claudeCheckKey, openai: openaiCheckKey };
  function hostedProvider(req: express.Request): HostedProvider {
    if (!local) throw fail(403, 'forbidden', 'Clés non modifiables ici');
    const p = req.params.provider as HostedProvider;
    if (!HOSTED_PROVIDERS.includes(p)) throw Object.assign(new Error(`Fournisseur inconnu : ${p}`), { status: 404 });
    if (keyInfo(p).source === 'env') throw fail(409, 'keyFromEnv', 'Clé fixée dans .env');
    return p;
  }
  app.get('/api/settings/keys', (_req, res) => {
    if (!local) throw fail(403, 'forbidden', 'Clés non visibles ici');
    res.json(Object.fromEntries(HOSTED_PROVIDERS.map((p) => [p, keyInfo(p)])));
  });
  app.put('/api/settings/keys/:provider', async (req, res) => {
    const p = hostedProvider(req);
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!/^[!-~]{20,300}$/.test(key)) throw fail(400, 'keyInvalid', 'Clé mal formée');
    await checkKey[p](key);
    setKey(p, key);
    res.json(keyInfo(p));
  });
  app.delete('/api/settings/keys/:provider', (req, res) => {
    const p = hostedProvider(req);
    setKey(p, null);
    res.json(keyInfo(p));
  });

  // Dossier de la bibliothèque (application locale : ni en démo, ni sur un service en ligne).
  const folder = () => {
    if (!local || !options.libraryFolder) throw fail(403, 'forbidden', 'Dossier non modifiable ici');
    return options.libraryFolder;
  };
  app.get('/api/settings/library', async (_req, res) => {
    res.json(await folder().info());
  });
  // Boîte « Choisir un dossier » de Windows, ouverte sur cet ordinateur (titre traduit par l'interface).
  app.post('/api/settings/library/pick', async (req, res) => {
    const f = folder();
    const title = typeof req.body?.title === 'string' ? req.body.title.slice(0, 200) : '';
    res.json({ path: await f.pick(title) });
  });
  app.put('/api/settings/library', async (req, res) => {
    const f = folder();
    const path = req.body?.path;
    if (path !== null && (typeof path !== 'string' || !path.trim() || path.length > 1000)) throw fail(400, 'folderInvalid', 'Chemin manquant');
    const result = await f.change(path === null ? null : path.trim(), req.body?.move === true);
    res.json({ ...result, folder: await f.info() });
  });

  // Installation du modèle recommandé (et de lui seul : pas de téléchargement arbitraire).
  // Réponse en NDJSON : une ligne de progression par étape, une ligne `error` en cas d'échec.
  app.post('/api/llm/pull', async (_req, res) => {
    if (!local) throw fail(403, 'forbidden', 'Installation impossible ici');
    res.setHeader('content-type', 'application/x-ndjson');
    try {
      for await (const p of ollamaPull(RECOMMENDED_MODEL.model)) {
        res.write(JSON.stringify(p) + '\n');
        if (p.error) break;
      }
    } catch (e) {
      res.write(JSON.stringify({ status: 'error', error: (e as Error).message }) + '\n');
    }
    res.end();
  });

  app.post('/api/llm/generate', async (req, res) => {
    const body = req.body as GenerateRequest;
    checkType(body.type);
    checkPrompt(body.prompt);
    forceAi(body);
    if (demo) Object.assign(body, { provider: 'ollama', model: await demoModel() });
    // Objet d'une vue : payé par le prompt de la vue ; l'enregistrer coûtera un prompt.
    const ticket = service && credits.take(userOf(req), body.ticket) ? (body.ticket as string) : null;
    try {
      const out = await withAi(req, body.provider, () => generate(specs[body.type], body), !!ticket);
      if (ticket) credits.remember(userOf(req), body.type, out.params);
      res.json(out);
    } catch (e) {
      if (ticket) credits.giveBack(ticket);
      throw e;
    }
  });

  app.post('/api/llm/compose', async (req, res) => {
    const body = req.body as ComposeRequest;
    checkPrompt(body.prompt);
    forceAi(body);
    if (demo) Object.assign(body, { provider: 'ollama', model: await demoModel() });
    const user = userOf(req);
    // Catalogue de la bibliothèque de l'utilisateur (50 objets récents par type au plus).
    const catalog: Catalog = {};
    for (const type of [...VIEW_ELEMENT_TYPES, 'skybox']) {
      const items = await store.list(user, type);
      items.sort((x, y) => y.item.updatedAt.localeCompare(x.item.updatedAt));
      catalog[type] = items.slice(0, 50).map(({ item }) => ({ id: item.id, name: item.name }));
    }
    const load = async (type: string, id: string) => {
      const item = await store.get(user, type, id);
      return item ? { name: item.name, params: sanitize(specs[type], item.params), updatedAt: item.updatedAt } : null;
    };
    const out: ComposeResponse = await withAi(req, body.provider, () => composeView(body, catalog, load));
    if (service) {
      // Appels que le navigateur fera ensuite (créations et retouches), payés par ce prompt.
      const calls = out.elements.filter((e) => e.description || e.edit).length + (out.skybox.description || out.skybox.edit ? 1 : 0);
      out.ticket = credits.grant(user, calls);
    }
    res.json(out);
  });

  app.get('/api/library/:type', async (req, res) => {
    const { type } = req.params;
    checkType(type);
    const entries: LibraryEntry[] = (await store.list(userOf(req), type)).map(({ item, hasThumbnail, thumbUrl }) => ({
      id: item.id,
      type,
      name: item.name,
      updatedAt: item.updatedAt,
      thumb: thumbUrl ?? (hasThumbnail ? `/api/library/${type}/${item.id}/thumb.png?v=${encodeURIComponent(item.updatedAt)}` : null),
    }));
    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json(entries);
  });

  app.get('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const item = await store.get(userOf(req), type, id);
    if (!item) throw Object.assign(new Error('Objet introuvable'), { status: 404 });
    // Une fiche d'une version antérieure est complétée avec les valeurs par défaut.
    item.params = sanitize(specs[type], item.params);
    res.json(item);
  });

  app.get('/api/library/:type/:id/thumb.png', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const png = await store.thumbnail(userOf(req), type, id);
    if (!png) throw Object.assign(new Error('Vignette introuvable'), { status: 404 });
    res.type('png').send(png);
  });

  app.put('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    const user = userOf(req);
    const { name, params, thumbnail } = req.body as { name: string; params: unknown; thumbnail?: string };
    const prev = await store.get(user, type, id);
    const maxItems = demo ? DEMO_MAX_OBJECTS : service?.maxItems;
    if (maxItems !== undefined && !prev) {
      if ((await store.count(user, Object.keys(specs))) >= maxItems) throw fail(403, 'libraryFull', `Bibliothèque pleine (${maxItems} objets)`);
    }
    const now = new Date().toISOString();
    const item: LibraryItem = {
      id,
      type,
      name: String(name || 'Sans nom').slice(0, 80),
      version: specs[type].version,
      params: sanitize(specs[type], params),
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    const png = thumbnail?.startsWith('data:image/png;base64,') ? Buffer.from(thumbnail.split(',')[1], 'base64') : undefined;
    // Objet créé par un prompt de vue, enregistré tel quel : il coûte maintenant son prompt.
    const day = usageDay();
    const owed = !!service && credits.claim(user, type, item.params);
    if (owed && !(await service!.usage.consume(user, day, service!.promptsPerDay))) {
      credits.unclaim(user, type, item.params);
      throw fail(429, 'saveQuota', "Plus de prompts aujourd'hui pour enregistrer cet objet créé par une vue");
    }
    try {
      await store.put(user, item, png);
    } catch (e) {
      if (owed) {
        credits.unclaim(user, type, item.params);
        await service!.usage.refund(user, day).catch(() => {});
      }
      throw e;
    }
    res.json(item);
  });

  app.delete('/api/library/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    checkType(type);
    checkId(id);
    await store.remove(userOf(req), type, id);
    res.json({ ok: true });
  });

  // En production, le serveur sert aussi l'interface compilée.
  // Interface compilée : `dist/`, ou le dossier où l'exécutable l'a extraite (`ASTRA_DIST`).
  const dist = process.env.ASTRA_DIST ?? join(ROOT, 'dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
  }

  app.use((err: Error & { status?: number; code?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if ((err.status ?? 500) >= 500) console.error(err.message);
    // `code` : cause connue, que l'interface traduit (quota, file pleine, invitation…).
    res.status(err.status ?? 500).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  });

  return app;
}
