import type { SupabaseClient } from '@supabase/supabase-js';
import { checked, serverClient } from './supabase.ts';

/** Durée pendant laquelle une réponse de la liste est gardée (une requête de moins à chaque appel d'API). */
const CACHE_MS = 60_000;

export interface BetaInvite {
  email: string;
  note: string | null;
  createdAt: string;
}

/**
 * Bêta sur invitation : adresses autorisées. Supabase refuse déjà la création d'un compte hors de la
 * liste (crochet `hook_beta_invite`, avant tout envoi d'e-mail) ; le serveur vérifie aussi chaque
 * requête, pour qu'un compte retiré de la liste (ou créé avant elle) n'ait plus accès.
 */
export interface BetaInvites {
  has(email: string): Promise<boolean>;
  add(email: string, note?: string): Promise<void>;
  remove(email: string): Promise<boolean>;
  list(): Promise<BetaInvite[]>;
}

/** Demande d'accès : adresse refusée par le crochet d'inscription (table `beta_requests`). */
export interface BetaRequest {
  email: string;
  locale: string | null;
  attempts: number;
  createdAt: string;
}

/** Adresse telle que la liste la garde (casse ignorée). */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** En mémoire (tests). */
export class MemoryBetaInvites implements BetaInvites {
  private invites = new Map<string, BetaInvite>();

  constructor(emails: string[] = []) {
    for (const e of emails) this.invites.set(normalizeEmail(e), { email: normalizeEmail(e), note: null, createdAt: new Date().toISOString() });
  }

  async has(email: string) {
    return this.invites.has(normalizeEmail(email));
  }

  async add(email: string, note?: string) {
    const e = normalizeEmail(email);
    this.invites.set(e, { email: e, note: note ?? null, createdAt: this.invites.get(e)?.createdAt ?? new Date().toISOString() });
  }

  async remove(email: string) {
    return this.invites.delete(normalizeEmail(email));
  }

  async list() {
    return [...this.invites.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

/** Table `beta_invites` (`supabase/migrations/`), atteinte avec la clé secrète. */
export class SupabaseBetaInvites implements BetaInvites {
  private db: SupabaseClient;
  private cache = new Map<string, { ok: boolean; until: number }>();

  constructor(url: string, secretKey: string, options: { fetch?: typeof fetch } = {}) {
    this.db = serverClient(url, secretKey, options);
  }

  async has(email: string) {
    const e = normalizeEmail(email);
    const hit = this.cache.get(e);
    if (hit && hit.until > Date.now()) return hit.ok;
    const row = checked(await this.db.from('beta_invites').select('email').eq('email', e).maybeSingle(), 'beta', 'Service indisponible');
    this.cache.set(e, { ok: !!row, until: Date.now() + CACHE_MS });
    return !!row;
  }

  async add(email: string, note?: string) {
    const e = normalizeEmail(email);
    checked(await this.db.from('beta_invites').upsert({ email: e, ...(note !== undefined ? { note } : {}) }), 'beta');
    // Demande satisfaite : elle quitte la liste des demandes.
    checked(await this.db.from('beta_requests').delete().eq('email', e), 'beta');
    this.cache.delete(e);
  }

  /** Demandes en attente, les plus anciennes d'abord. */
  async requests(): Promise<BetaRequest[]> {
    const rows = checked(await this.db.from('beta_requests').select('email, locale, attempts, created_at').order('created_at'), 'beta');
    return (rows ?? []).map((r: { email: string; locale: string | null; attempts: number; created_at: string }) => ({ email: r.email, locale: r.locale, attempts: r.attempts, createdAt: r.created_at }));
  }

  /** Écarte une demande sans inviter. */
  async dismiss(email: string) {
    const rows = checked(await this.db.from('beta_requests').delete().eq('email', normalizeEmail(email)).select('email'), 'beta');
    return (rows ?? []).length > 0;
  }

  async remove(email: string) {
    const e = normalizeEmail(email);
    const rows = checked(await this.db.from('beta_invites').delete().eq('email', e).select('email'), 'beta');
    this.cache.delete(e);
    return (rows ?? []).length > 0;
  }

  async list() {
    const rows = checked(await this.db.from('beta_invites').select('email, note, created_at').order('created_at'), 'beta');
    return (rows ?? []).map((r: { email: string; note: string | null; created_at: string }) => ({ email: r.email, note: r.note, createdAt: r.created_at }));
  }
}
