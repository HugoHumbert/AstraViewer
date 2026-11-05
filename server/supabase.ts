import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Client de Supabase côté serveur : pas de session à garder ni à rafraîchir. `fetch` : pour les tests. */
export function serverClient(url: string, key: string, options: { fetch?: typeof fetch } = {}): SupabaseClient {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: options.fetch ? { fetch: options.fetch } : undefined,
  });
}

/**
 * Résultat d'une requête à Supabase : en cas d'échec, erreur 500 sans détail pour le navigateur (le
 * détail reste dans le journal du serveur). `what` nomme l'opération dans le journal ; `message` est
 * renvoyé au navigateur.
 */
export function checked<T>(r: { data: T; error: { message: string } | null }, what: string, message = 'Stockage indisponible'): T {
  if (r.error) {
    console.error(`Supabase (${what}) : ${r.error.message}`);
    throw Object.assign(new Error(message), { status: 500 });
  }
  return r.data;
}
