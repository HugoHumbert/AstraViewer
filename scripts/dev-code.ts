/**
 * Code de connexion au service en ligne sans e-mail, pour les essais sur le projet Supabase d'essai
 * (tant que l'envoi d'e-mails n'est pas configuré) : `npm run dev:code -- adresse@exemple.fr`.
 * Crée le compte s'il n'existe pas, avec la langue du système (celle des e-mails de code, comme un
 * compte créé depuis l'écran de connexion). Demande la clé secrète (.env) : jamais utilisable du navigateur.
 */
import { createClient } from '@supabase/supabase-js';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: secret } = process.env;
const email = process.argv[2]?.trim();
if (!url || !secret || !email?.includes('@')) {
  console.error('Usage : npm run dev:code -- adresse@exemple.fr   (SUPABASE_URL et SUPABASE_SECRET_KEY dans .env)');
  process.exit(1);
}

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('fr') ? 'fr' : 'en';
const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email, options: { data: { locale } } });
if (error || !data.properties?.email_otp) {
  console.error(`Code impossible : ${error?.message ?? 'réponse inattendue'}`);
  process.exit(1);
}
console.log(`Code pour ${email} : ${data.properties.email_otp} (valable une heure, une seule fois)`);
