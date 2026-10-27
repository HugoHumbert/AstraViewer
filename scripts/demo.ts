/**
 * Gestion des invités de la démo (le serveur de démo relit les invitations à chaud).
 *
 *   npm run demo:invite -- "Alice" [--days 7] [--prompts 60]   nouvelle invitation, affiche le lien
 *   npm run demo:list                                           invités, expiration, appels du jour
 *   npm run demo:link -- g-1a2b3c4d [--days 7]                  nouveau lien pour un invité (l'ancien ne marche plus)
 *   npm run demo:revoke -- g-1a2b3c4d                           retire l'accès
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../server/app.ts';
import { DEFAULT_DAYS, DEFAULT_PROMPTS, DemoInvites, type Invite } from '../server/demo.ts';

const DIR = process.env.ASTRA_DEMO_DIR ?? join(ROOT, 'demo');
const invites = new DemoInvites(DIR);
const [command, ...args] = process.argv.slice(2);

function option(name: string): number | undefined {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = Number(args[i + 1]);
  if (!Number.isFinite(v) || v <= 0) fail(`--${name} attend un nombre positif`);
  args.splice(i, 2);
  return v;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Lien complet si l'adresse du tunnel est connue (écrite par `npm run demo`). */
function link(token: string) {
  const file = join(DIR, 'url.txt');
  const base = existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
  return base ? `${base}/join/${token}` : `<adresse de la démo>/join/${token}   (adresse inconnue : lancer d'abord npm run demo)`;
}

const date = (iso: string) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function show(invite: Invite, token: string) {
  console.log(`\n${invite.name} (${invite.id}) : ${invite.promptsPerDay} appels à l'IA par jour, jusqu'au ${date(invite.expiresAt)}`);
  console.log(`Lien à envoyer (affiché une seule fois) :\n\n  ${link(token)}\n`);
}

switch (command) {
  case 'invite': {
    const days = option('days') ?? DEFAULT_DAYS;
    const promptsPerDay = Math.round(option('prompts') ?? DEFAULT_PROMPTS);
    const name = args.join(' ').trim();
    if (!name) fail('Usage : npm run demo:invite -- "Prénom" [--days 7] [--prompts 60]');
    const { invite, token } = invites.create({ name, days, promptsPerDay });
    show(invite, token);
    break;
  }
  case 'link': {
    const days = option('days');
    const renewed = invites.renew(args[0] ?? '', days);
    if (!renewed) fail(`Invité inconnu : ${args[0] ?? '(aucun)'} (voir npm run demo:list)`);
    show(renewed.invite, renewed.token);
    break;
  }
  case 'revoke':
    if (!invites.revoke(args[0] ?? '')) fail(`Invité inconnu : ${args[0] ?? '(aucun)'}`);
    console.log(`Accès retiré : ${args[0]}`);
    break;
  case 'list': {
    const list = invites.list();
    if (!list.length) console.log('Aucun invité.');
    const now = new Date();
    for (const i of list) {
      const state = i.revoked ? 'retiré' : new Date(i.expiresAt) <= now ? 'expiré' : `jusqu'au ${date(i.expiresAt)}`;
      const { used, limit } = invites.quota(i);
      console.log(`${i.id}  ${i.name.padEnd(20)}  ${state.padEnd(32)}  aujourd'hui : ${used}/${limit}`);
    }
    break;
  }
  default:
    fail('Commandes : invite, list, link, revoke (voir docs/demo.md)');
}
