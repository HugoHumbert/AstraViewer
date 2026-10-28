import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Réglages locaux et clés des IA hébergées (ANTHROPIC_API_KEY, OPENAI_API_KEY) : fichier `.env`
// à la racine, non versionné (modèle : `.env.example`). Une variable déjà définie l'emporte.
const file = process.env.ASTRA_ENV_FILE ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (existsSync(file)) process.loadEnvFile(file);
