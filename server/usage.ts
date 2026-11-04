import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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

/** Échec de Supabase : erreur 500 sans détail pour le navigateur (le détail reste dans le journal). */
function check<T>(r: { data: T; error: { message: string } | null }, what: string): T {
  if (r.error) {
    console.error(`Supabase (${what}) : ${r.error.message}`);
    throw Object.assign(new Error('Quota indisponible'), { status: 500 });
  }
  return r.data;
}

/** Table `prompt_usage` et fonctions `consume_prompt` / `refund_prompt` (`supabase/migrations/`). */
export class SupabaseUsage implements PromptUsage {
  private db: SupabaseClient;

  constructor(url: string, secretKey: string, options: { fetch?: typeof fetch } = {}) {
    this.db = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: options.fetch ? { fetch: options.fetch } : undefined,
    });
  }

  async used(user: string, day: string) {
    const row = check(await this.db.from('prompt_usage').select('prompts').eq('user_id', user).eq('day', day).maybeSingle(), 'quota');
    return (row as { prompts: number } | null)?.prompts ?? 0;
  }

  async consume(user: string, day: string, limit: number) {
    return check(await this.db.rpc('consume_prompt', { p_user: user, p_day: day, p_limit: limit }), 'quota') === true;
  }

  async refund(user: string, day: string) {
    check(await this.db.rpc('refund_prompt', { p_user: user, p_day: day }), 'quota');
  }
}
