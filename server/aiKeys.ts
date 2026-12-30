import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Clés des IA hébergées. Deux sources : l'environnement (`.env`), prioritaire, et les clés saisies
 * dans l'interface, gardées dans `.astra/keys.json` (non versionné). Elles restent sur le serveur :
 * l'interface n'en reçoit jamais que les 4 derniers caractères.
 *
 * Dans l'application de bureau, les clés du fichier sont **chiffrées** (`setKeyProtector`, `safeStorage`
 * d'Electron : DPAPI sous Windows, trousseau du système sous Linux ; exigé par winget, règle 1.5.4) : le
 * fichier ne se lit que depuis le compte Windows qui l'a écrit. Un ancien fichier en clair est chiffré
 * au premier chargement. Sans protecteur (`npm run dev`, essais), le fichier reste en clair.
 */
export type HostedProvider = 'claude' | 'openai';
export const HOSTED_PROVIDERS: HostedProvider[] = ['claude', 'openai'];
const ENV: Record<HostedProvider, string> = { claude: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' };

/** Chiffrement fourni par l'hôte (texte ↔ base64 chiffré). `decrypt` lève une erreur si c'est illisible. */
export interface KeyProtector {
  name: string;
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

/** Fichier chiffré : `{ protected: <nom du protecteur>, keys: { claude: <base64> } }`. Ancien format : `{ claude: <clé> }`. */
interface ProtectedFile {
  protected: string;
  keys: Partial<Record<HostedProvider, string>>;
}

const file = () => process.env.ASTRA_KEYS_FILE ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.astra', 'keys.json');

let protector: KeyProtector | null = null;
let saved: Partial<Record<HostedProvider, string>> | null = null;

/** À appeler avant toute lecture de clé (application de bureau, une fois Electron prêt). */
export function setKeyProtector(p: KeyProtector | null) {
  protector = p;
  saved = null;
}

function isProtected(data: unknown): data is ProtectedFile {
  return !!data && typeof data === 'object' && typeof (data as ProtectedFile).protected === 'string';
}

function load() {
  if (saved) return saved;
  const data: unknown = existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) : {};
  const keys: Partial<Record<HostedProvider, string>> = {};
  if (isProtected(data)) {
    for (const p of HOSTED_PROVIDERS) {
      const cipher = data.keys?.[p];
      if (!cipher) continue;
      // Illisible (autre compte, autre machine, pas de protecteur) : comme si la clé n'existait pas ;
      // elle sera à saisir de nouveau. Jamais de texte chiffré pris pour une clé.
      try {
        if (protector && protector.name === data.protected) keys[p] = protector.decrypt(cipher);
      } catch {
        console.error(`Clé ${p} illisible (chiffrée sur un autre compte ou une autre machine) : à saisir de nouveau.`);
      }
    }
    saved = keys;
  } else {
    for (const p of HOSTED_PROVIDERS) {
      const key = (data as Record<string, unknown>)[p];
      if (typeof key === 'string' && key) keys[p] = key;
    }
    saved = keys;
    // Ancien fichier en clair : chiffré tout de suite.
    if (protector && Object.keys(keys).length) write(keys);
  }
  return saved;
}

function write(keys: Partial<Record<HostedProvider, string>>) {
  let body: unknown = keys;
  if (protector) {
    const out: ProtectedFile = { protected: protector.name, keys: {} };
    for (const p of HOSTED_PROVIDERS) if (keys[p]) out.keys[p] = protector.encrypt(keys[p]!);
    body = out;
  }
  mkdirSync(dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp`;
  writeFileSync(tmp, JSON.stringify(body, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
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
  write(next);
  saved = next;
}

/** Pour les tests : oublie le cache (le fichier a été changé ou supprimé). */
export function forgetKeys() {
  saved = null;
}
