/**
 * Applique les scripts de `supabase/migrations/` à la base du service en ligne (outil officiel de
 * Supabase, qui garde la liste de ceux déjà passés). Adresse lue dans `SUPABASE_DB_URL` (.env) :
 * elle contient le mot de passe, on ne l'affiche jamais.
 *
 *   npm run db:migrate              applique
 *   npm run db:migrate -- --dry-run montre seulement ce qui serait appliqué
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error('SUPABASE_DB_URL manque (.env) : chaîne « Session pooler » du bouton Connect de Supabase.');
  process.exit(1);
}

// Version figée : un changement de l'outil ne doit pas modifier la base sans qu'on le décide.
const args = ['-y', 'supabase@3.0.0', 'db', 'push', `--remote="${url}"`, ...process.argv.slice(2)];
// Sous Windows, npx est un script .cmd : il faut passer par le shell, d'où les guillemets autour de l'adresse.
const r = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', args, { shell: true, encoding: 'utf8' });
const hide = (s: string) => s.split(url).join('<SUPABASE_DB_URL>');
process.stdout.write(hide(r.stdout ?? ''));
process.stderr.write(hide(r.stderr ?? ''));
process.exit(r.status ?? 1);
