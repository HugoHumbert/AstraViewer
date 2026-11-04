import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Utilisateur d'une session valide. */
export interface AccountUser {
  id: string;
  email: string | null;
}

/**
 * Comptes du service en ligne. Le navigateur se connecte directement chez le fournisseur et envoie
 * son jeton de session à chaque requête (`Authorization: Bearer`) ; le serveur le vérifie ici.
 */
export interface Accounts {
  /** Utilisateur du jeton s'il est valide et non expiré, sinon null. */
  verify(token: string): Promise<AccountUser | null>;
  /** Ce que le navigateur reçoit pour se connecter : adresse et clé publique, jamais la clé secrète. */
  client: { url: string; publishableKey: string };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Comptes Supabase : jeton vérifié par sa signature (clés publiques du projet, gardées en cache). */
export class SupabaseAccounts implements Accounts {
  private auth: SupabaseClient['auth'];
  client: { url: string; publishableKey: string };

  constructor(url: string, publishableKey: string) {
    this.client = { url, publishableKey };
    this.auth = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }).auth;
  }

  async verify(token: string): Promise<AccountUser | null> {
    if (!token || token.length > 4096) return null;
    const { data, error } = await this.auth.getClaims(token);
    const claims = data?.claims;
    // Seuls les jetons d'un utilisateur connecté comptent (pas la clé publique, pas un anonyme).
    if (error || !claims || claims.role !== 'authenticated' || claims.is_anonymous || !UUID.test(String(claims.sub))) return null;
    return { id: String(claims.sub), email: typeof claims.email === 'string' ? claims.email : null };
  }
}
