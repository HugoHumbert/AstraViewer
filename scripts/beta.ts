/**
 * Bêta sur invitation du service en ligne : liste des adresses autorisées (table `beta_invites`).
 *   npm run beta:invite -- adresse@exemple.fr [--note "ami de Paul"]
 *   npm run beta:list
 *   npm run beta:revoke -- adresse@exemple.fr
 * Demande la clé secrète (.env), jamais affichée. La liste s'applique au projet de SUPABASE_URL.
 */
import { existsSync } from 'node:fs';
import { normalizeEmail, SupabaseBetaInvites } from '../server/beta.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: secret } = process.env;
const [command, ...args] = process.argv.slice(2);
const usage = () => {
  console.error('Usage : npm run beta:invite -- adresse [--note "…"] | beta:list | beta:revoke -- adresse   (SUPABASE_URL et SUPABASE_SECRET_KEY dans .env)');
  process.exit(1);
};
if (!url || !secret) usage();
const invites = new SupabaseBetaInvites(url!, secret!);
const project = new URL(url!).host.split('.')[0];
const email = args[0] && !args[0].startsWith('--') ? normalizeEmail(args[0]) : '';
const noteAt = args.indexOf('--note');
const note = noteAt >= 0 ? args[noteAt + 1]?.slice(0, 200) : undefined;

try {
  if (command === 'invite') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) usage();
    await invites.add(email, note);
    console.log(`${email} invité (projet ${project}). Il peut se connecter avec cette adresse.`);
  } else if (command === 'revoke') {
    if (!email) usage();
    console.log((await invites.remove(email)) ? `${email} retiré de la liste (projet ${project}) : plus d'accès d'ici une minute.` : `${email} n'était pas sur la liste.`);
  } else if (command === 'list') {
    const list = await invites.list();
    if (!list.length) console.log(`Aucune adresse invitée (projet ${project}).`);
    for (const i of list) console.log(`${i.createdAt.slice(0, 10)}  ${i.email}${i.note ? `  (${i.note})` : ''}`);
  } else usage();
} catch (e) {
  console.error(`Échec : ${(e as Error).message}`);
  process.exit(1);
}
