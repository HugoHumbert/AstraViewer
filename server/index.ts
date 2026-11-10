// En premier : les autres modules lisent leurs réglages (`process.env`) dès leur chargement.
import './env.ts';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, DEFAULT_RATE_LIMIT, ROOT } from './app.ts';
import { DemoInvites } from './demo.ts';
import { FileStore } from './store.ts';
import { LibraryFolder, libraryRoot } from './libraryFolder.ts';
import { specs } from '../shared/registry.ts';
import { startTunnel } from './tunnel.ts';
import { SupabaseStore } from './supabaseStore.ts';
import { SupabaseAccounts } from './accounts.ts';
import { SupabaseUsage } from './usage.ts';
import { SupabaseViewCredits } from './viewCredits.ts';
import { SupabaseBetaInvites } from './beta.ts';
import { Lifecycle } from './lifecycle.ts';
import { checked, serverClient } from './supabase.ts';

const DEFAULT_LIBRARY = process.env.ASTRA_LIBRARY ?? join(ROOT, 'library');
const SETTINGS = process.env.ASTRA_SETTINGS_FILE ?? join(ROOT, '.astra', 'settings.json');
const DEMO_DIR = process.env.ASTRA_DEMO_DIR ?? join(ROOT, 'demo');
const demo = process.argv.includes('--demo');
// Service en ligne : comptes et bibliothèque chez Supabase (SUPABASE_* dans .env).
const service = process.argv.includes('--service');
// La démo a son propre port : l'application locale (npm run dev) reste utilisable à côté.
const PORT = Number(process.env.PORT ?? (demo ? 5175 : 5174));

if (service) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: publishable, SUPABASE_SECRET_KEY: secret } = process.env;
  if (!url || !publishable || !secret) {
    console.error('Service en ligne : SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY et SUPABASE_SECRET_KEY sont nécessaires (.env).');
    process.exit(1);
  }
  // IA fournie (clé ANTHROPIC_API_KEY du serveur) et quotas par compte, réglables.
  const limit = (name: string, fallback: number) => {
    const n = Number(process.env[name] ?? fallback);
    return Number.isInteger(n) && n >= 0 ? n : fallback;
  };
  const options = {
    provider: 'claude' as const,
    model: process.env.SERVICE_MODEL ?? 'claude-haiku-5-5',
    usage: new SupabaseUsage(url, secret),
    promptsPerDay: limit('SERVICE_PROMPTS_PER_DAY', 10),
    maxItems: limit('SERVICE_MAX_ITEMS', 50),
    credits: new SupabaseViewCredits(url, secret),
    // Bêta sur invitation (liste gérée par `npm run beta:invite`).
    invites: process.env.SERVICE_INVITE_ONLY === '1' ? new SupabaseBetaInvites(url, secret) : undefined,
  };
  // Prêt si la base répond (requête légère) ; arrêt propre au signal d'arrêt d'un déploiement.
  const db = serverClient(url, secret);
  const seconds = (name: string, fallback: number) => limit(name, fallback) * 1000;
  const lifecycle = new Lifecycle({
    check: async () => void checked(await db.from('items').select('id').limit(1), 'healthz'),
    announceMs: seconds('SHUTDOWN_ANNOUNCE_SECONDS', 5),
    graceMs: seconds('SHUTDOWN_GRACE_SECONDS', 60),
  });
  const app = createApp(new SupabaseStore(url, secret), {
    accounts: new SupabaseAccounts(url, publishable, secret),
    service: options,
    lifecycle,
    // Un relais devant le conteneur (celui de l'hébergeur) ; limite de débit par adresse, 0 pour l'enlever.
    trustProxy: limit('TRUST_PROXY', 1),
    rateLimit: limit('RATE_LIMIT_PER_MINUTE', DEFAULT_RATE_LIMIT),
  });
  lifecycle.listen(app, PORT, () =>
    console.log(
      `Service AstraViewer sur http://localhost:${PORT} (comptes : ${new URL(url).host} ; IA : ${options.model}, ${options.promptsPerDay} prompts par jour, ${options.maxItems} créations${options.invites ? ' ; bêta sur invitation' : ''})`,
    ),
  );
} else if (!demo) {
  // Dossier choisi dans l'interface (`.astra/settings.json`), sinon `library/`.
  const store = new FileStore(libraryRoot(SETTINGS, DEFAULT_LIBRARY));
  const libraryFolder = new LibraryFolder(store, SETTINGS, DEFAULT_LIBRARY, Object.keys(specs));
  createApp(store, { libraryFolder }).listen(PORT, () => console.log(`API AstraViewer sur http://localhost:${PORT} (bibliothèque : ${store.root})`));
} else {
  // La démo garde toujours `library/` (les invités sont dans `library/users/`).
  const LIBRARY = DEFAULT_LIBRARY;
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    console.error("Interface non compilée : lancer `npm run demo` (qui compile d'abord).");
    process.exit(1);
  }
  const invites = new DemoInvites(DEMO_DIR);
  // Express 5 appelle ce rappel aussi en cas d'échec : sans ce contrôle, le tunnel s'ouvrait vers
  // l'ancien serveur resté sur le port (qui ne connaît pas les nouvelles invitations).
  createApp(new FileStore(LIBRARY), { demo: invites }).listen(PORT, (err?: Error) => {
    if (err) {
      console.error((err as NodeJS.ErrnoException).code === 'EADDRINUSE'
        ? `Le port ${PORT} est déjà utilisé (une autre démo tourne encore ?). Arrêtez-la ou choisissez un autre port (PORT=5176).`
        : `Démarrage impossible : ${err.message}`);
      process.exit(1);
    }
    console.log(`Démo AstraViewer sur http://localhost:${PORT} (invités : ${invites.list().filter((i) => !i.revoked).length})`);
    if (process.argv.includes('--no-tunnel')) return;
    startTunnel(
      PORT,
      (url) => {
        mkdirSync(DEMO_DIR, { recursive: true });
        writeFileSync(join(DEMO_DIR, 'url.txt'), url);
        console.log(`\nAdresse publique : ${url}`);
        console.log('Inviter quelqu\'un : npm run demo:invite -- "Prénom"   (liste : npm run demo:list)\n');
      },
      () => console.log('\ncloudflared absent : la démo n\'est visible que sur ce réseau. Installation : winget install --id Cloudflare.cloudflared (voir docs/demo.md)\n'),
    );
  });
}
