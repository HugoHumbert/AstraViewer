import { createHash, randomBytes } from 'node:crypto';

/** Durée d'un ticket de vue : de quoi créer ses objets, pas de quoi en garder pour plus tard. */
const TICKET_MS = 15 * 60_000;
/** Durée pendant laquelle un objet créé par une vue reste « à payer » s'il est enregistré. */
const CREATION_MS = 7 * 86_400_000;

/**
 * Service en ligne : un prompt de vue compte pour un seul prompt, objets créés compris (demande d'Hugo :
 * l'utilisateur n'y gagne rien tant qu'ils restent dans la vue). La composition donne un ticket qui
 * paie les appels à l'IA qu'elle demande (créations, retouches) ; chaque fiche ainsi obtenue est
 * retenue par son empreinte, et l'enregistrer dans la bibliothèque coûte alors un prompt (une fois).
 * En mémoire : perdu au redémarrage du serveur (l'enregistrement devient gratuit, rien de grave).
 */
export class ViewCredits {
  private tickets = new Map<string, { user: string; left: number; expires: number }>();
  private creations = new Map<string, number>();

  constructor(private now = () => Date.now()) {}

  /** Ticket pour `calls` appels à l'IA, au nom de `user` (aucun s'il n'y a rien à créer). */
  grant(user: string, calls: number): string | undefined {
    this.sweep();
    if (calls <= 0) return undefined;
    const ticket = randomBytes(16).toString('hex');
    this.tickets.set(ticket, { user, left: calls, expires: this.now() + TICKET_MS });
    return ticket;
  }

  /** Prend un appel sur le ticket (seulement celui de `user`, encore valable). */
  take(user: string, ticket: unknown): boolean {
    const t = typeof ticket === 'string' ? this.tickets.get(ticket) : undefined;
    if (!t || t.user !== user || t.left <= 0 || t.expires < this.now()) return false;
    t.left--;
    return true;
  }

  /** Appel échoué : rendu au ticket. */
  giveBack(ticket: string) {
    const t = this.tickets.get(ticket);
    if (t) t.left++;
  }

  /** Fiche obtenue grâce à un ticket : l'enregistrer coûtera un prompt. */
  remember(user: string, type: string, params: unknown) {
    this.creations.set(fingerprint(user, type, params), this.now() + CREATION_MS);
  }

  /** Vrai si la fiche vient d'une vue et n'a pas encore été payée ; elle ne l'est qu'une fois. */
  claim(user: string, type: string, params: unknown): boolean {
    const k = fingerprint(user, type, params);
    const expires = this.creations.get(k);
    if (expires === undefined || expires < this.now()) return false;
    this.creations.delete(k);
    return true;
  }

  /** Enregistrement refusé ou échoué : la fiche reste à payer. */
  unclaim(user: string, type: string, params: unknown) {
    this.remember(user, type, params);
  }

  private sweep() {
    const now = this.now();
    for (const [k, t] of this.tickets) if (t.expires < now) this.tickets.delete(k);
    for (const [k, e] of this.creations) if (e < now) this.creations.delete(k);
  }
}

/** Empreinte d'une fiche validée (`sanitize` donne toujours le même ordre des champs). */
function fingerprint(user: string, type: string, params: unknown) {
  return createHash('sha256').update(`${user}/${type}/${JSON.stringify(params)}`).digest('base64url');
}
