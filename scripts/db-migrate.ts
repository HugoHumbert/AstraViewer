/**
 * Applique les scripts de `supabase/migrations/` à la base du service en ligne (outil officiel de
 * Supabase, qui garde la liste de ceux déjà passés). Adresse lue dans `.env` : `SUPABASE_DB_URL` (projet
 * d'essai) ou, avec `--prod`, `SUPABASE_PROD_DB_URL` (production). Elle contient le mot de passe : on ne
 * l'affiche jamais.
 *
 *   npm run db:migrate                       applique au projet d'essai
 *   npm run db:migrate -- --dry-run          montre seulement ce qui serait appliqué
 *   npm run db:migrate -- --prod [--dry-run] même chose sur la production
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const prod = process.argv.includes('--prod');
const name = prod ? 'SUPABASE_PROD_DB_URL' : 'SUPABASE_DB_URL';
const url = process.env[name];
if (!url) {
  console.error(`${name} manque (.env) : chaîne « Session pooler » du bouton Connect de Supabase.`);
  process.exit(1);
}
console.log(`Base visée : ${prod ? 'PRODUCTION' : "projet d'essai"} (${name})`);

// Version figée : un changement de l'outil ne doit pas modifier la base sans qu'on le décide.
const rest = process.argv.slice(2).filter((a) => a !== '--prod');
const args = ['-y', 'supabase@3.0.0', 'db', 'push', `--remote="${url}"`, ...rest];
// Sous Windows, npx est un script .cmd : il faut passer par le shell, d'où les guillemets autour de l'adresse.
const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, { shell: true, encoding: 'utf8' });
// Masque l'adresse entière et, au cas où l'outil la découperait, le mot de passe seul.
const password = /^[^:]+:\/\/[^:]+:(.+)@[^@]+$/.exec(url)?.[1];
const hide = (s: string) => {
  let out = s.split(url).join(`<${name}>`);
  if (password) out = out.split(password).join('<mot de passe>').split(encodeURIComponent(password)).join('<mot de passe>');
  return out;
};
process.stdout.write(hide(r.stdout ?? ''));
process.stderr.write(hide(r.stderr ?? ''));
process.exit(r.status ?? 1);
