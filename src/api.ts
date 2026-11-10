import type { ComposeRequest, ComposeResponse, GenerateRequest, GenerateResponse, LibraryEntry, LibraryFolderInfo, LibraryItem, LlmStatus, PullProgress, SessionInfo } from '../shared/registry.ts';
import { t, type MessageKey } from './i18n/index.ts';

/** Causes d'erreur connues du serveur (`code`), traduites dans la langue de l'interface. */
const ERROR_CODES = ['keyInvalid', 'keyFromEnv', 'quota', 'busy', 'invite', 'libraryFull', 'promptTooLong', 'aiOffline', 'forbidden', 'noKey', 'providerAuth', 'providerRateLimit', 'providerFailed', 'refused', 'folderInvalid', 'folderNested', 'folderUnwritable', 'signIn', 'saveQuota', 'notInvited', 'aiUnavailable', 'tooManyRequests'];

/** Service en ligne : jeton de la session, et ce qu'on fait quand le serveur ne la reconnaît plus. */
let sessionToken: (() => Promise<string | null>) | null = null;
let onSignedOut: ((reason: 'signIn' | 'notInvited') => void) | null = null;
export function useAccount(token: () => Promise<string | null>, signedOut: (reason: 'signIn' | 'notInvited') => void) {
  sessionToken = token;
  onSignedOut = signedOut;
}

async function headers(json: boolean): Promise<Record<string, string>> {
  const h: Record<string, string> = json ? { 'content-type': 'application/json' } : {};
  const token = await sessionToken?.();
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: await headers(!!body),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (res.status === 401 && data.code === 'signIn') onSignedOut?.('signIn');
  if (res.status === 403 && data.code === 'notInvited') onSignedOut?.('notInvited');
  if (!res.ok) {
    const message = data.code && ERROR_CODES.includes(data.code) ? t(`error.${data.code}` as MessageKey, { detail: data.error ?? '' }) : (data.error ?? `Erreur ${res.status}`);
    throw Object.assign(new Error(message), { status: res.status, code: data.code });
  }
  return data as T;
}

export type HostedProvider = 'claude' | 'openai';
/** Clé d'une IA hébergée vue par l'interface : d'où elle vient et sa fin, jamais la clé elle-même. */
export interface KeyInfo {
  source: 'env' | 'app' | null;
  hint: string | null;
}

/** Installation du modèle recommandé ; la progression arrive en NDJSON (une ligne par étape). */
async function pull(onProgress: (p: PullProgress) => void): Promise<void> {
  const res = await fetch('/api/llm/pull', { method: 'POST', headers: await headers(false) });
  if (!res.ok || !res.body) throw new Error(`Erreur ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += value;
    const lines = buffer.split(String.fromCharCode(10));
    buffer = done ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      if (!line.trim()) continue;
      const p = JSON.parse(line) as PullProgress;
      if (p.error) throw new Error(p.error);
      onProgress(p);
    }
    if (done) return;
  }
}

export const api = {
  pull,
  session: () => call<SessionInfo>('GET', '/api/session'),
  keys: () => call<Record<HostedProvider, KeyInfo>>('GET', '/api/settings/keys'),
  saveKey: (provider: HostedProvider, key: string) => call<KeyInfo>('PUT', `/api/settings/keys/${provider}`, { key }),
  removeKey: (provider: HostedProvider) => call<KeyInfo>('DELETE', `/api/settings/keys/${provider}`),
  libraryFolder: () => call<LibraryFolderInfo>('GET', '/api/settings/library'),
  /** Ouvre la boîte « Choisir un dossier » sur l'ordinateur ; null si l'utilisateur annule. */
  pickLibraryFolder: (title: string) => call<{ path: string | null }>('POST', '/api/settings/library/pick', { title }),
  /** `path` null : dossier par défaut. `move` : y déplacer les créations actuelles. */
  setLibraryFolder: (path: string | null, move: boolean) =>
    call<{ moved: number; kept: number; folder: LibraryFolderInfo }>('PUT', '/api/settings/library', { path, move }),
  llmStatus: () => call<LlmStatus>('GET', '/api/llm/status'),
  generate: (req: GenerateRequest) => call<GenerateResponse>('POST', '/api/llm/generate', req),
  compose: (req: ComposeRequest) => call<ComposeResponse>('POST', '/api/llm/compose', req),
  list: (type: string) => call<LibraryEntry[]>('GET', `/api/library/${type}`),
  load: (type: string, id: string) => call<LibraryItem>('GET', `/api/library/${type}/${id}`),
  save: (type: string, id: string, item: { name: string; params: unknown; thumbnail?: string }) =>
    call<LibraryItem>('PUT', `/api/library/${type}/${id}`, item),
  remove: (type: string, id: string) => call<{ ok: true }>('DELETE', `/api/library/${type}/${id}`),
  /** Service en ligne : supprime le compte et toutes ses créations. */
  deleteAccount: () => call<{ ok: true }>('DELETE', '/api/account'),
};
