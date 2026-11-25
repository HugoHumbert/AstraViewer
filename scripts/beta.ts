/**
 * Bêta sur invitation du service en ligne : liste des adresses autorisées (table `beta_invites`).
 *   npm run beta:invite -- adresse@exemple.fr [--note "ami de Paul"] [--prod]
 *   npm run beta:list [-- --prod]
 *   npm run beta:revoke -- adresse@exemple.fr [--prod]
 *   npm run beta:requests [-- --prod]              demandes en attente (adresses refusées à la connexion)
 *   npm run beta:requests -- --invite-all [--prod] invite toutes les demandes en attente
 *   npm run beta:dismiss -- adresse@exemple.fr [--prod]   écarte une demande sans inviter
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
  console.error('Usage : npm run beta:invite -- adresse [--note "…"] [--prod] | beta:list [-- --prod] | beta:revoke -- adresse [--prod] | beta:requests [-- --invite-all] [--prod] | beta:dismiss -- adresse [--prod]   (clés dans .env)');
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
  } else if (command === 'requests') {
    const list = await invites.requests();
    if (!list.length) console.log(`Aucune demande en attente (projet ${project}).`);
    else if (args.includes('--invite-all')) {
      for (const r of list) await invites.add(r.email, 'demande');
      console.log(`${list.length} adresse(s) invitée(s) (projet ${project}) :`);
      for (const r of list) console.log(`  ${r.email}`);
    } else {
      console.log(`${list.length} demande(s) en attente (projet ${project}) :`);
      for (const r of list) console.log(`${r.createdAt.slice(0, 10)}  ${r.email}${r.locale ? `  [${r.locale}]` : ''}${r.attempts > 1 ? `  (${r.attempts} essais)` : ''}`);
      console.log('Inviter : npm run beta:invite -- adresse' + (prod ? ' --prod' : '') + ', ou toutes : npm run beta:requests -- --invite-all' + (prod ? ' --prod' : ''));
    }
  } else if (command === 'dismiss') {
    if (!email) usage();
    console.log((await invites.dismiss(email)) ? `Demande de ${email} écartée (projet ${project}).` : `Aucune demande de ${email}.`);
  } else usage();
} catch (e) {
  console.error(`Échec : ${(e as Error).message}`);
  process.exit(1);
}
