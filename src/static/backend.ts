import { sanitize } from '../../shared/spec.ts';
import { MAX_PROMPT, specs, type ComposeRequest, type ComposeResponse, type GenerateRequest, type GenerateResponse, type LibraryEntry, type LibraryItem, type LlmStatus, type PullProgress } from '../../shared/registry.ts';
import { VIEW_ELEMENT_TYPES } from '../../shared/view.ts';
import { generate as llmGenerate, llmStatus as status, ollamaPull, RECOMMENDED_MODEL } from '../../server/llm.ts';
import { composeView, type Catalog } from '../../server/compose.ts';
import { claudeCheckKey } from '../../server/claude.ts';
import { openaiCheckKey } from '../../server/openai.ts';
import { HOSTED_PROVIDERS, keyInfo, setKey, type HostedProvider, type KeyInfo } from './keys.ts';
import { browserLibrary } from './library.ts';
import type { Api } from '../api.ts';

/**
 * Version statique (site sans serveur, GitHub Pages) : ce que fait `server/app.ts` dans l'application
 * locale, mais dans le navigateur. Bibliothèque dans IndexedDB, clés dans le stockage de la page,
 * appels directs à Ollama (sur l'ordinateur du visiteur), Claude ou ChatGPT (avec sa clé). Les mêmes
 * vérifications que le serveur (`sanitize`, identifiants, longueur du prompt) protègent l'interface
 * d'une fiche abîmée. Chargé à la demande par `src/api.ts` (`__STATIC__`).
 */

/** Erreur avec un `code` que `src/api.ts` traduit, comme une réponse d'erreur du serveur. */
function fail(status: number, code: string, message: string) {
  return Object.assign(new Error(message), { status, code });
}

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
function check(type: string, id?: string) {
  if (!specs[type]) throw fail(404, '', `Type inconnu : ${type}`);
  if (id !== undefined && !ID.test(id)) throw fail(400, '', `Identifiant invalide : ${id}`);
}
function checkPrompt(prompt: unknown) {
  if (typeof prompt !== 'string' || !prompt.trim()) throw fail(400, '', 'Prompt vide');
  if (prompt.length > MAX_PROMPT) throw fail(400, 'promptTooLong', `Prompt trop long (${MAX_PROMPT} caractères au plus)`);
}

/** Vignette : un PNG en adresse `data:` de taille raisonnable (1 Mo une fois décodé), sinon aucune. */
const MAX_THUMBNAIL = Math.ceil((1024 * 1024 * 4) / 3) + 32;
function thumbnailOf(dataUrl: unknown): string | null {
  return typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,iVBORw0KGgo') && dataUrl.length <= MAX_THUMBNAIL ? dataUrl : null;
}

async function load(type: string, id: string): Promise<LibraryItem> {
  check(type, id);
  const stored = await browserLibrary.get(type, id);
  if (!stored) throw fail(404, '', 'Objet introuvable');
  // Une fiche d'une version antérieure est complétée avec les valeurs par défaut.
  return { ...stored.item, params: sanitize(specs[type], stored.item.params) };
}

async function list(type: string): Promise<LibraryEntry[]> {
  check(type);
  const entries = (await browserLibrary.list(type)).map(({ item, thumbnail }) => ({ id: item.id, type, name: item.name, updatedAt: item.updatedAt, thumb: thumbnail }));
  return entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function save(type: string, id: string, body: { name: string; params: unknown; thumbnail?: string }): Promise<LibraryItem> {
  check(type, id);
  const prev = await browserLibrary.get(type, id);
  const now = new Date().toISOString();
  const item: LibraryItem = {
    id,
    type,
    name: String(body.name || 'Sans nom').slice(0, 80),
    version: specs[type].version,
    params: sanitize(specs[type], body.params),
    createdAt: prev?.item.createdAt ?? now,
    updatedAt: now,
  };
  // Pas de nouvelle vignette : on garde l'ancienne (comme le serveur).
  await browserLibrary.put({ item, thumbnail: thumbnailOf(body.thumbnail) ?? prev?.thumbnail ?? null });
  return item;
}

async function compose(req: ComposeRequest): Promise<ComposeResponse> {
  checkPrompt(req.prompt);
  // Catalogue de la bibliothèque (50 objets récents par type au plus), comme le serveur.
  const types = [...VIEW_ELEMENT_TYPES, 'skybox'];
  const catalog: Catalog = {};
  for (const type of types) catalog[type] = (await list(type)).slice(0, 50).map((e) => ({ id: e.id, name: e.name }));
  const get = async (type: string, id: string) => {
    const item = await load(type, id).catch(() => null);
    return item ? { name: item.name, params: item.params, updatedAt: item.updatedAt } : null;
  };
  return composeView(req, catalog, get);
}

async function generate(req: GenerateRequest): Promise<GenerateResponse> {
  check(req.type);
  checkPrompt(req.prompt);
  return llmGenerate(specs[req.type], req);
}

const checkKey: Record<HostedProvider, (key: string) => Promise<void>> = { claude: claudeCheckKey, openai: openaiCheckKey };
async function saveKey(provider: HostedProvider, key: string): Promise<KeyInfo> {
  if (!HOSTED_PROVIDERS.includes(provider)) throw fail(404, '', `Fournisseur inconnu : ${provider}`);
  key = key.trim();
  if (!/^[!-~]{20,300}$/.test(key)) throw fail(400, 'keyInvalid', 'Clé mal formée');
  await checkKey[provider](key);
  setKey(provider, key);
  return keyInfo(provider);
}

async function pull(onProgress: (p: PullProgress) => void): Promise<void> {
  for await (const p of ollamaPull(RECOMMENDED_MODEL.model)) {
    if (p.error) throw new Error(p.error);
    onProgress(p);
  }
}

const forbidden = () => Promise.reject(fail(403, 'forbidden', 'Indisponible dans la version en ligne'));

export const staticBackend = {
  pull,
  session: async () => ({ demo: false, static: true }),
  keys: async () => Object.fromEntries(HOSTED_PROVIDERS.map((p) => [p, keyInfo(p)])) as Record<HostedProvider, KeyInfo>,
  saveKey,
  removeKey: async (provider: HostedProvider) => {
    setKey(provider, null);
    return keyInfo(provider);
  },
  libraryFolder: forbidden,
  pickLibraryFolder: forbidden,
  setLibraryFolder: forbidden,
  llmStatus: (): Promise<LlmStatus> => status(),
  generate,
  compose,
  list,
  load,
  save,
  remove: async (type: string, id: string) => {
    check(type, id);
    await browserLibrary.remove(type, id);
    return { ok: true as const };
  },
  deleteAccount: forbidden,
} satisfies Api;
