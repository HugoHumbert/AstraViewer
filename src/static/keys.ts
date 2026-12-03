import { storage } from '../ui/dom.ts';

/**
 * Version statique (site sans serveur) : remplace `server/aiKeys.ts` à la compilation (voir
 * `vite.config.ts`). Les clés Claude et ChatGPT de l'utilisateur restent dans **son** navigateur
 * (stockage local de la page) ; elles partent seulement vers Anthropic ou OpenAI, jamais ailleurs.
 * Mêmes exports que `server/aiKeys.ts`.
 */
export type HostedProvider = 'claude' | 'openai';
export const HOSTED_PROVIDERS: HostedProvider[] = ['claude', 'openai'];

const KEY = 'astra.keys';

function load(): Partial<Record<HostedProvider, string>> {
  try {
    const raw = storage.get(KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<HostedProvider, string>>) : {};
  } catch {
    return {};
  }
}

export function getKey(provider: HostedProvider): string | null {
  return load()[provider] ?? null;
}

export interface KeyInfo {
  /** Jamais `env` ici : pas de fichier `.env` dans un navigateur. */
  source: 'env' | 'app' | null;
  hint: string | null;
}

export function keyInfo(provider: HostedProvider): KeyInfo {
  const key = load()[provider];
  return { source: key ? 'app' : null, hint: key ? `…${key.slice(-4)}` : null };
}

export function setKey(provider: HostedProvider, key: string | null) {
  const next = { ...load() };
  if (key) next[provider] = key;
  else delete next[provider];
  storage.set(KEY, JSON.stringify(next));
}

export function forgetKeys() {}
