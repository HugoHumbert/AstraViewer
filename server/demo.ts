import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Invitations du mode démo : un lien `/join/<jeton>` donne à un invité sa propre bibliothèque
 * et un quota d'appels à l'IA par jour, jusqu'à une date d'expiration.
 *
 * Deux fichiers, chacun écrit par un seul programme :
 * - `invites.json`, écrit par la commande `npm run demo:invite` (le serveur le relit s'il change) ;
 * - `usage.json`, écrit par le serveur (compteurs du jour).
 * Seule l'empreinte SHA-256 du jeton est gardée : le lien n'est affiché qu'une fois.
 */
export interface Invite {
  /** Identifiant de l'invité, qui sert aussi d'utilisateur de la bibliothèque (`g-` + 8 caractères). */
  id: string;
  name: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  /** Appels à l'IA autorisés par jour (UTC). */
  promptsPerDay: number;
  revoked?: boolean;
}

export type InviteStatus = 'ok' | 'expired' | 'revoked' | 'unknown';

export interface Quota {
  used: number;
  limit: number;
}

export const DEFAULT_DAYS = 7;
export const DEFAULT_PROMPTS = 60;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export class DemoInvites {
  private invites: Invite[] = [];
  private stamp = '';
  private usage: Record<string, { day: string; count: number }> = {};

  constructor(private dir: string, private now: () => Date = () => new Date()) {
    const usage = join(dir, 'usage.json');
    if (existsSync(usage)) this.usage = JSON.parse(readFileSync(usage, 'utf8'));
  }

  private get file() {
    return join(this.dir, 'invites.json');
  }

  private fileStamp() {
    if (!existsSync(this.file)) return 'absent';
    const st = statSync(this.file);
    return `${st.mtimeMs}:${st.size}`;
  }

  /** Relit les invitations si le fichier a changé (ajout ou révocation pendant que le serveur tourne). */
  private load(): Invite[] {
    const stamp = this.fileStamp();
    if (stamp !== this.stamp) {
      this.invites = stamp === 'absent' ? [] : (JSON.parse(readFileSync(this.file, 'utf8')) as Invite[]);
      this.stamp = stamp;
    }
    return this.invites;
  }

  private saveInvites(list: Invite[]) {
    this.write('invites.json', list);
    this.invites = list;
    this.stamp = this.fileStamp();
  }

  private write(name: string, data: unknown) {
    mkdirSync(this.dir, { recursive: true });
    // Écriture puis renommage : un lecteur ne voit jamais un fichier à moitié écrit.
    const tmp = join(this.dir, `${name}.tmp`);
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, join(this.dir, name));
  }

  list(): Invite[] {
    return [...this.load()];
  }

  /** Nouvelle invitation ; le jeton n'est renvoyé qu'ici. */
  create(opts: { name: string; days?: number; promptsPerDay?: number }): { invite: Invite; token: string } {
    const list = this.load();
    const token = randomBytes(24).toString('base64url');
    const now = this.now();
    const days = opts.days ?? DEFAULT_DAYS;
    const invite: Invite = {
      id: `g-${randomBytes(4).toString('hex')}`,
      name: opts.name.trim().slice(0, 60) || 'Invité',
      tokenHash: hash(token),
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
      promptsPerDay: opts.promptsPerDay ?? DEFAULT_PROMPTS,
    };
    this.saveInvites([...list, invite]);
    return { invite, token };
  }

  /** Nouveau jeton pour un invité existant (l'ancien lien ne marche plus ; la bibliothèque est gardée). */
  renew(id: string, days?: number): { invite: Invite; token: string } | null {
    const list = this.load();
    const invite = list.find((i) => i.id === id);
    if (!invite) return null;
    const token = randomBytes(24).toString('base64url');
    invite.tokenHash = hash(token);
    invite.revoked = false;
    if (days !== undefined) invite.expiresAt = new Date(this.now().getTime() + days * 86_400_000).toISOString();
    this.saveInvites(list);
    return { invite, token };
  }

  revoke(id: string): boolean {
    const list = this.load();
    const invite = list.find((i) => i.id === id);
    if (!invite) return false;
    invite.revoked = true;
    this.saveInvites(list);
    return true;
  }

  check(token: string | undefined): { status: InviteStatus; invite?: Invite } {
    if (!token) return { status: 'unknown' };
    const h = hash(token);
    const invite = this.load().find((i) => i.tokenHash === h);
    if (!invite) return { status: 'unknown' };
    if (invite.revoked) return { status: 'revoked' };
    if (new Date(invite.expiresAt) <= this.now()) return { status: 'expired' };
    return { status: 'ok', invite };
  }

  private today() {
    return this.now().toISOString().slice(0, 10);
  }

  quota(invite: Invite): Quota {
    const u = this.usage[invite.id];
    return { used: u?.day === this.today() ? u.count : 0, limit: invite.promptsPerDay };
  }

  /** Compte un appel à l'IA ; faux si le quota du jour est atteint. */
  consume(invite: Invite): boolean {
    const { used, limit } = this.quota(invite);
    if (used >= limit) return false;
    this.usage[invite.id] = { day: this.today(), count: used + 1 };
    this.write('usage.json', this.usage);
    return true;
  }

  /** Rend un appel qui a échoué (l'invité n'y est pour rien). */
  refund(invite: Invite) {
    const u = this.usage[invite.id];
    if (u?.day === this.today() && u.count > 0) {
      u.count--;
      this.write('usage.json', this.usage);
    }
  }
}
