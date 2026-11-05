import type express from 'express';
import type { Server } from 'node:http';

export interface LifecycleOptions {
  /** Vérifie que le serveur peut servir (accès à la base) ; lève une erreur sinon. */
  check?: () => Promise<void>;
  /** Durée pendant laquelle un résultat de `check` est réutilisé (les hébergeurs interrogent souvent). */
  cacheMs?: number;
  /**
   * Après le signal d'arrêt, temps pendant lequel on sert encore normalement en annonçant l'arrêt
   * (`/healthz` en 503) : l'hébergeur a le temps de ne plus nous envoyer personne.
   */
  announceMs?: number;
  /** Temps laissé aux requêtes en cours (appels à l'IA compris) avant de couper. */
  graceMs?: number;
}

/**
 * Vie du serveur hébergé (service en ligne) : `/healthz` pour l'hébergeur (prêt ou non), et arrêt
 * propre au signal d'arrêt d'un déploiement : les requêtes en cours (un appel à Claude dure plusieurs
 * secondes) se terminent au lieu d'être coupées, avec leur prompt compté ou rendu normalement.
 */
export class Lifecycle {
  /** Arrêt demandé : `/healthz` répond 503, les connexions gardées ouvertes sont fermées après chaque réponse. */
  draining = false;
  private last: { ok: boolean; at: number } | null = null;
  private checking: Promise<boolean> | null = null;
  private server: Server | null = null;
  private stopping: Promise<void> | null = null;

  constructor(private options: LifecycleOptions = {}) {}

  /** Prêt à servir ? (résultat de `check` gardé `cacheMs`, une seule vérification à la fois) */
  async ready(now = Date.now()): Promise<boolean> {
    if (this.draining) return false;
    if (!this.options.check) return true;
    if (this.last && now - this.last.at < (this.options.cacheMs ?? 10_000)) return this.last.ok;
    this.checking ??= this.options.check().then(
      () => true,
      (e) => (console.error(`Vérification d'état : ${(e as Error).message}`), false),
    ).then((ok) => {
      this.last = { ok, at: Date.now() };
      this.checking = null;
      return ok;
    });
    return this.checking;
  }

  /** `/healthz` (hors de `/api` : sans connexion) et fermeture des connexions pendant l'arrêt. */
  install(app: express.Express) {
    app.use((_req, res, next) => {
      if (this.draining) res.setHeader('connection', 'close');
      next();
    });
    app.get('/healthz', async (_req, res) => {
      const ok = await this.ready();
      res.status(ok ? 200 : 503).set('cache-control', 'no-store').json({ ok, ...(this.draining ? { draining: true } : {}) });
    });
  }

  /** Démarre le serveur et arrête proprement à SIGTERM (hébergeur) ou SIGINT (Ctrl+C). */
  listen(app: express.Express, port: number, onListening: () => void): Server {
    this.server = app.listen(port, onListening);
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.once(signal, () => {
        console.log(`${signal} reçu : arrêt après les requêtes en cours.`);
        this.stop().then(() => process.exit(0));
      });
    }
    return this.server;
  }

  /** Arrêt en trois temps : annonce, plus de nouvelles connexions, fin des requêtes en cours (ou coupure). */
  stop(server = this.server): Promise<void> {
    this.stopping ??= (async () => {
      this.draining = true;
      await new Promise((r) => setTimeout(r, this.options.announceMs ?? 5_000));
      if (!server) return;
      const closed = new Promise<void>((r) => server.close(() => r()));
      // Connexions gardées ouvertes : fermées dès qu'elles n'ont plus de requête en cours.
      const idle = setInterval(() => server.closeIdleConnections(), 250);
      server.closeIdleConnections();
      const grace = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), this.options.graceMs ?? 60_000).unref());
      if ((await Promise.race([closed, grace])) === 'timeout') {
        console.error('Arrêt : requêtes encore en cours après le délai, coupées.');
        server.closeAllConnections();
      }
      clearInterval(idle);
    })();
    return this.stopping;
  }
}
