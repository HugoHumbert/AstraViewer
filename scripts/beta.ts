/**
 * Bêta sur invitation du service en ligne : liste des adresses autorisées (table `beta_invites`).
 *   npm run beta:invite -- adresse@exemple.fr [--note "ami de Paul"] [--prod]
 *   npm run beta:list [-- --prod]
 *   npm run beta:revoke -- adresse@exemple.fr [--prod]
 * Demande la clé secrète (.env), jamais affichée. Projet d'essai (SUPABASE_URL, SUPABASE_SECRET_KEY) par
 * défaut ; avec `--prod`, la production (SUPABASE_PROD_URL, SUPABASE_PROD_SECRET_KEY).
 */
import { existsSync } from 'node:fs';
import { normalizeEmail, SupabaseBetaInvites } from '../server/beta.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const [command, ...args] = process.argv.slice(2);
const prod = args.includes('--prod');
const url = prod ? process.env.SUPABASE_PROD_URL : process.env.SUPABASE_URL;
const secret = prod ? process.env.SUPABASE_PROD_SECRET_KEY : process.env.SUPABASE_SECRET_KEY;
const usage = () => {
  console.error('Usage : npm run beta:invite -- adresse [--note "…"] [--prod] | beta:list [-- --prod] | beta:revoke -- adresse [--prod]   (clés dans .env)');
  process.exit(1);
};
if (!url || !secret) usage();
const invites = new SupabaseBetaInvites(url!, secret!);
const project = `${prod ? 'PRODUCTION' : "d'essai"} ${new URL(url!).host.split('.')[0]}`;
const noteAt = args.indexOf('--note');
const note = noteAt >= 0 ? args[noteAt + 1]?.slice(0, 200) : undefined;
// Adresse : premier argument qui n'est ni une option ni le texte de --note.
const first = args.find((a, i) => !a.startsWith('--') && !(noteAt >= 0 && i === noteAt + 1));
const email = first ? normalizeEmail(first) : '';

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
