import OpenAI from 'openai';
import type { LlmStatus } from '../shared/registry.ts';
import { hostedSchema } from './hostedSchema.ts';
import { getKey } from './aiKeys.ts';
import { providerError } from './providerError.ts';

/**
 * ChatGPT (OpenAI) : API Responses, sortie JSON stricte (`text.format`). La clé (`OPENAI_API_KEY`
 * ou saisie dans l'interface, voir `aiKeys.ts`) reste sur le serveur.
 * Modèles proposés : `OPENAI_MODELS` (séparés par des virgules), le premier étant celui par défaut.
 */
const OPENAI_MODELS = (globalThis.process?.env.OPENAI_MODELS ?? 'gpt-5.5,gpt-5-mini')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);

const key = () => getKey('openai');

/**
 * Vérifie une clé avant de l'enregistrer : la liste des modèles est gratuite et demande une clé valide.
 */
export async function openaiCheckKey(apiKey: string): Promise<void> {
  try {
    await new OpenAI({ apiKey, maxRetries: 1, dangerouslyAllowBrowser: true }).models.list();
  } catch (e) {
    if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) throw providerError('providerAuth', 'OpenAI', e);
    throw providerError('providerFailed', 'OpenAI', e);
  }
}

export function openaiStatus(): LlmStatus['providers'][number] {
  const available = !!key();
  return {
    id: 'openai',
    label: 'ChatGPT (OpenAI)',
    available,
    models: available ? OPENAI_MODELS : [],
    defaultModel: available ? OPENAI_MODELS[0] : null,
    ...(available ? {} : { reason: 'noKey' as const }),
  };
}

export async function openaiChat(model: string, system: string, user: string, schema: object): Promise<unknown> {
  const apiKey = key();
  if (!apiKey) throw Object.assign(new Error('Clé OpenAI absente'), { status: 503, code: 'noKey' });
  // Client créé à chaque appel : il prend le `fetch` du moment (les tests le simulent).
  // `dangerouslyAllowBrowser` : version statique (voir `claude.ts`).
  const client = new OpenAI({ apiKey, maxRetries: 1, dangerouslyAllowBrowser: true });
  let res: OpenAI.Responses.Response;
  try {
    res = await client.responses.create({
      model,
      instructions: system,
      input: user,
      text: { format: { type: 'json_schema', name: 'astraviewer', strict: true, schema: hostedSchema(schema) as Record<string, unknown> } },
    });
  } catch (e) {
    if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) throw providerError('providerAuth', 'OpenAI', e);
    if (e instanceof OpenAI.RateLimitError) throw providerError('providerRateLimit', 'OpenAI', e);
    if (e instanceof OpenAI.APIError) throw providerError('providerFailed', 'OpenAI', e);
    throw e;
  }
  // Un refus arrive comme un contenu `refusal` à la place du texte.
  const refused = res.output.some((o) => o.type === 'message' && o.content.some((c) => c.type === 'refusal'));
  if (refused) throw providerError('refused', 'OpenAI');
  if (res.status === 'incomplete') throw providerError('providerFailed', 'OpenAI', new Error('réponse tronquée'));
  if (!res.output_text) throw providerError('providerFailed', 'OpenAI', new Error('réponse vide'));
  if (res.usage) console.log(`OpenAI ${res.model} : ${res.usage.input_tokens} jetons lus, ${res.usage.output_tokens} écrits`);
  return JSON.parse(res.output_text);
}
