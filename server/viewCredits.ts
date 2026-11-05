import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checked, serverClient } from './supabase.ts';

/** Durée d'un ticket de vue : de quoi créer ses objets, pas de quoi en garder pour plus tard. */
const TICKET_MS = 15 * 60_000;
/** Durée pendant laquelle un objet créé par une vue reste « à payer » s'il est enregistré. */
const CREATION_MS = 7 * 86_400_000;

/**
 * Service en ligne : un prompt de vue compte pour un seul prompt, objets créés compris (demande d'Hugo :
 * l'utilisateur n'y gagne rien tant qu'ils restent dans la vue). La composition donne un ticket qui
 * paie les appels à l'IA qu'elle demande (créations, retouches) ; chaque fiche ainsi obtenue est
 * retenue par son empreinte, et l'enregistrer dans la bibliothèque coûte alors un prompt (une fois).
 */
export interface ViewCredits {
  /** Ticket pour `calls` appels à l'IA, au nom de `user` (aucun s'il n'y a rien à créer). */
  grant(user: string, calls: number): Promise<string | undefined>;
  /** Prend un appel sur le ticket (seulement celui de `user`, encore valable). */
  take(user: string, ticket: unknown): Promise<boolean>;
  /** Appel échoué : rendu au ticket. */
  giveBack(ticket: string): Promise<void>;
  /** Fiche obtenue grâce à un ticket : l'enregistrer coûtera un prompt. */
  remember(user: string, type: string, params: unknown): Promise<void>;
  /** Vrai si la fiche vient d'une vue et n'a pas encore été payée ; elle ne l'est qu'une fois. */
  claim(user: string, type: string, params: unknown): Promise<boolean>;
  /** Enregistrement refusé ou échoué : la fiche reste à payer. */
  unclaim(user: string, type: string, params: unknown): Promise<void>;
}

const newTicket = () => randomBytes(16).toString('hex');
const isTicket = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{32}$/.test(t);

/** Empreinte d'une fiche validée (`sanitize` donne toujours le même ordre des champs). */
function fingerprint(user: string, type: string, params: unknown) {
  return createHash('sha256').update(`${user}/${type}/${JSON.stringify(params)}`).digest('base64url');
}

/** En mémoire (tests, essais) : perdu au redémarrage, propre à une seule machine. */
export class MemoryViewCredits implements ViewCredits {
  private tickets = new Map<string, { user: string; left: number; expires: number }>();
  private creations = new Map<string, number>();

  constructor(private now = () => Date.now()) {}

  async grant(user: string, calls: number) {
    this.sweep();
    if (calls <= 0) return undefined;
    const ticket = newTicket();
    this.tickets.set(ticket, { user, left: calls, expires: this.now() + TICKET_MS });
    return ticket;
  }

  async take(user: string, ticket: unknown) {
    const t = isTicket(ticket) ? this.tickets.get(ticket) : undefined;
    if (!t || t.user !== user || t.left <= 0 || t.expires < this.now()) return false;
    t.left--;
    return true;
  }

  async giveBack(ticket: string) {
    const t = this.tickets.get(ticket);
    if (t) t.left++;
  }

  async remember(user: string, type: string, params: unknown) {
    this.creations.set(fingerprint(user, type, params), this.now() + CREATION_MS);
  }

  async claim(user: string, type: string, params: unknown) {
    const k = fingerprint(user, type, params);
    const expires = this.creations.get(k);
    if (expires === undefined || expires < this.now()) return false;
    this.creations.delete(k);
    return true;
  }

  unclaim(user: string, type: string, params: unknown) {
    return this.remember(user, type, params);
  }

  private sweep() {
    const now = this.now();
    for (const [k, t] of this.tickets) if (t.expires < now) this.tickets.delete(k);
    for (const [k, e] of this.creations) if (e < now) this.creations.delete(k);
  }
}

/**
 * Tables `view_tickets` et `view_creations` (`supabase/migrations/`) : partagées par toutes les machines
 * du serveur, gardées d'un déploiement à l'autre. Prise et réclamation en une seule instruction
 * (deux demandes simultanées ne prennent pas le même appel).
 */
export class SupabaseViewCredits implements ViewCredits {
  private db: SupabaseClient;

  constructor(url: string, secretKey: string, options: { fetch?: typeof fetch } = {}) {
    this.db = serverClient(url, secretKey, options);
  }

  private async rpc<T>(fn: string, args: Record<string, unknown>) {
    return checked(await this.db.rpc(fn, args), fn, 'Service indisponible') as T;
  }

  async grant(user: string, calls: number) {
    if (calls <= 0) return undefined;
    const ticket = newTicket();
    await this.rpc('grant_view_ticket', { p_ticket: ticket, p_user: user, p_calls: calls, p_seconds: TICKET_MS / 1000 });
    return ticket;
  }

  async take(user: string, ticket: unknown) {
    if (!isTicket(ticket)) return false;
    return (await this.rpc<boolean>('take_view_ticket', { p_ticket: ticket, p_user: user })) === true;
  }

  async giveBack(ticket: string) {
    await this.rpc('give_back_view_ticket', { p_ticket: ticket });
  }

  async remember(user: string, type: string, params: unknown) {
    await this.rpc('remember_view_creation', { p_user: user, p_fingerprint: fingerprint(user, type, params), p_seconds: CREATION_MS / 1000 });
  }

  async claim(user: string, type: string, params: unknown) {
    return (await this.rpc<boolean>('claim_view_creation', { p_user: user, p_fingerprint: fingerprint(user, type, params) })) === true;
  }

  unclaim(user: string, type: string, params: unknown) {
    return this.remember(user, type, params);
  }
}
