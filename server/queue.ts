/**
 * File d'attente des appels à l'IA : un seul modèle sur une seule carte graphique, les demandes
 * passent une par une. Au-delà de `maxWaiting` demandes en attente, on refuse tout de suite
 * (mieux qu'une attente de plusieurs minutes qui finirait par expirer).
 */
export class AiQueue {
  private running = 0;
  private waiting: (() => void)[] = [];

  constructor(private concurrency = 1, private maxWaiting = 8) {}

  /** Demandes en cours ou en attente. */
  get size() {
    return this.running + this.waiting.length;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.running < this.concurrency) this.running++;
    else {
      if (this.waiting.length >= this.maxWaiting) {
        throw Object.assign(new Error("L'IA est très demandée : réessayez dans un instant."), { status: 503, code: 'busy' });
      }
      // La place est transmise directement par la demande qui se termine.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.running--;
    }
  }
}
