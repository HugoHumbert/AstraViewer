/**
 * Limite de débit par clé (une adresse), en fenêtres fixes : au plus `max` requêtes par fenêtre. Garde-fou
 * grossier contre un script qui martèle le serveur (vérification des jetons, base de données), pas un
 * quota : les prompts et les enregistrements ont les leurs (`policy.ts`). En mémoire, donc par conteneur.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { start: number; count: number }>();
  private swept: number;

  constructor(
    readonly max: number,
    readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {
    this.swept = now();
  }

  /** Compte une requête : 0 si elle passe, sinon le nombre de secondes à attendre. */
  hit(key: string): number {
    const now = this.now();
    this.sweep(now);
    let entry = this.hits.get(key);
    if (!entry || now - entry.start >= this.windowMs) {
      entry = { start: now, count: 0 };
      this.hits.set(key, entry);
    }
    entry.count++;
    return entry.count <= this.max ? 0 : Math.max(1, Math.ceil((entry.start + this.windowMs - now) / 1000));
  }

  /** Oublie les fenêtres terminées, une fois par fenêtre (la mémoire ne grossit pas avec le nombre d'adresses vues). */
  private sweep(now: number) {
    if (now - this.swept < this.windowMs) return;
    this.swept = now;
    for (const [key, entry] of this.hits) if (now - entry.start >= this.windowMs) this.hits.delete(key);
  }

  /** Nombre de clés suivies (pour les tests). */
  get size() {
    return this.hits.size;
  }
}

/**
 * Exécute les tâches d'une même clé l'une après l'autre (les clés différentes restent en parallèle).
 * Sert aux opérations « vérifier puis écrire » d'un même utilisateur (nombre de créations) : deux
 * requêtes simultanées passaient toutes les deux la vérification.
 */
export class Serial {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const result = (this.tails.get(key) ?? Promise.resolve()).then(task);
    const tail = result.catch(() => {});
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }

  /** Nombre de clés avec une tâche en cours (pour les tests). */
  get size() {
    return this.tails.size;
  }
}
