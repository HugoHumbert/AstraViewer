import type { SupabaseClient } from '@supabase/supabase-js';
import { checked, serverClient } from './supabase.ts';

/**
 * Prompts consommés par utilisateur et par jour (UTC), pour le quota du service en ligne. `consume`
 * prend un prompt s'il en reste, de façon sûre même avec des demandes simultanées.
 */
export interface PromptUsage {
  used(user: string, day: string): Promise<number>;
  consume(user: string, day: string, limit: number): Promise<boolean>;
  refund(user: string, day: string): Promise<void>;
}

/** Jour du quota : date UTC (le compteur repart à minuit UTC). */
export const usageDay = (now = new Date()) => now.toISOString().slice(0, 10);

/** En mémoire (tests, essais) : perdu au redémarrage. */
export class MemoryUsage implements PromptUsage {
  private counts = new Map<string, number>();

  async used(user: string, day: string) {
    return this.counts.get(`${user}/${day}`) ?? 0;
  }

  async consume(user: string, day: string, limit: number) {
    const k = `${user}/${day}`;
    const n = this.counts.get(k) ?? 0;
    if (n >= limit) return false;
    this.counts.set(k, n + 1);
    return true;
  }

  async refund(user: string, day: string) {
    const k = `${user}/${day}`;
    this.counts.set(k, Math.max(0, (this.counts.get(k) ?? 0) - 1));
  }
}

/** Table `prompt_usage` et fonctions `consume_prompt` / `refund_prompt` (`supabase/migrations/`). */
export class SupabaseUsage implements PromptUsage {
  private db: SupabaseClient;

  constructor(url: string, secretKey: string, options: { fetch?: typeof fetch } = {}) {
    this.db = serverClient(url, secretKey, options);
  }

  async used(user: string, day: string) {
    const row = checked(await this.db.from('prompt_usage').select('prompts').eq('user_id', user).eq('day', day).maybeSingle(), 'quota', 'Quota indisponible');
    return (row as { prompts: number } | null)?.prompts ?? 0;
  }

  async consume(user: string, day: string, limit: number) {
    return checked(await this.db.rpc('consume_prompt', { p_user: user, p_day: day, p_limit: limit }), 'quota', 'Quota indisponible') === true;
  }

  async refund(user: string, day: string) {
    checked(await this.db.rpc('refund_prompt', { p_user: user, p_day: day }), 'quota', 'Quota indisponible');
  }
}
