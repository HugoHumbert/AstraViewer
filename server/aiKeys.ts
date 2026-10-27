import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Clés des IA hébergées. Deux sources : l'environnement (`.env`), prioritaire, et les clés saisies
 * dans l'interface, gardées dans `.astra/keys.json` (non versionné). Elles restent sur le serveur :
 * l'interface n'en reçoit jamais que les 4 derniers caractères.
 */
export type HostedProvider = 'claude' | 'openai';
export const HOSTED_PROVIDERS: HostedProvider[] = ['claude', 'openai'];
const ENV: Record<HostedProvider, string> = { claude: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' };

const file = () => process.env.ASTRA_KEYS_FILE ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.astra', 'keys.json');

let saved: Partial<Record<HostedProvider, string>> | null = null;
function load() {
  if (!saved) saved = existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {};
  return saved!;
}

export function getKey(provider: HostedProvider): string | null {
  return process.env[ENV[provider]]?.trim() || load()[provider] || null;
}

export interface KeyInfo {
  /** `env` : fixée dans `.env` (non modifiable depuis l'interface) ; `app` : saisie dans l'interface. */
  source: 'env' | 'app' | null;
  /** Fin de la clé, pour la reconnaître. */
  hint: string | null;
}

export function keyInfo(provider: HostedProvider): KeyInfo {
  const env = process.env[ENV[provider]]?.trim();
  const key = env || load()[provider];
  return { source: env ? 'env' : key ? 'app' : null, hint: key ? `…${key.slice(-4)}` : null };
}

export function setKey(provider: HostedProvider, key: string | null) {
  const next = { ...load() };
  if (key) next[provider] = key;
  else delete next[provider];
  mkdirSync(dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
  saved = next;
}

/** Pour les tests : oublie le cache (le fichier a été changé ou supprimé). */
export function forgetKeys() {
  saved = null;
}
