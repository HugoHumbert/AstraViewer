import Anthropic from '@anthropic-ai/sdk';
import type { LlmStatus } from '../shared/registry.ts';
import { hostedSchema } from './hostedSchema.ts';
import { getKey } from './aiKeys.ts';
import { providerError } from './providerError.ts';

/**
 * Claude (Anthropic) : sortie JSON imposée par le schéma (`output_config.format`). La clé
 * (`ANTHROPIC_API_KEY` ou saisie dans l'interface, voir `aiKeys.ts`) reste sur le serveur.
 * Modèles proposés : `ANTHROPIC_MODELS` (séparés par des virgules), le premier étant celui par défaut.
 */
const CLAUDE_MODELS = (globalThis.process?.env.ANTHROPIC_MODELS ?? 'claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5')
  .split(',')
  .map((m) => m.trim())
  .filter(Boolean);

const key = () => getKey('claude');

/**
 * Vérifie une clé avant de l'enregistrer : la liste des modèles est gratuite et demande une clé valide.
 */
export async function claudeCheckKey(apiKey: string): Promise<void> {
  try {
    await new Anthropic({ apiKey, maxRetries: 1, dangerouslyAllowBrowser: true }).models.list();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw providerError('providerAuth', 'Claude', e);
    throw providerError('providerFailed', 'Claude', e);
  }
}

export function claudeStatus(): LlmStatus['providers'][number] {
  const available = !!key();
  return {
    id: 'claude',
    label: 'Claude (Anthropic)',
    available,
    models: available ? CLAUDE_MODELS : [],
    defaultModel: available ? CLAUDE_MODELS[0] : null,
    ...(available ? {} : { reason: 'noKey' as const }),
  };
}

/**
 * Schémas trop gros pour la sortie structurée (la planète, ~100 champs : « compiled grammar is too
 * large ») : réponse par un appel d'outil non strict (même schéma, sans grammaire). On ne l'apprend
 * qu'au premier refus, puis on s'en souvient pour ce schéma. Outil au choix du modèle (`auto`) avec une
 * consigne : Sonnet 5.5 refuse un outil imposé (« tool_choice: type "tool" … not supported »).
 */
const tooLarge = new Set<string>();
const TOOL = 'answer';

export async function claudeChat(model: string, system: string, user: string, schema: object): Promise<unknown> {
  const apiKey = key();
  if (!apiKey) throw Object.assign(new Error('Clé Claude absente'), { status: 503, code: 'noKey' });
  // Client créé à chaque appel : il prend le `fetch` du moment (les tests le simulent).
  // `dangerouslyAllowBrowser` : version statique, où le navigateur appelle Anthropic avec la clé de
  // l'utilisateur lui-même (sans effet sur le serveur).
  const client = new Anthropic({ apiKey, maxRetries: 1, dangerouslyAllowBrowser: true });
  const hosted = hostedSchema(schema) as Record<string, unknown>;
  const id = JSON.stringify(hosted);
  const ask = (asTool: boolean) =>
    client.beta.messages.create({
      model,
      max_tokens: 16000,
      system: asTool ? `${system}

Always answer by calling the "${TOOL}" tool, never in plain text.` : system,
      messages: [{ role: 'user', content: user }],
      // Effort explicite (Opus 5.5 le règle sinon à « medium », les autres à « high ») : choisir des
      // valeurs dans un schéma ne demande pas une longue réflexion.
      output_config: asTool ? { effort: 'medium' } : { effort: 'medium', format: { type: 'json_schema', schema: hosted } },
      ...(asTool
        ? { tools: [{ name: TOOL, description: 'Give the answer, following this schema.', input_schema: hosted as Anthropic.Beta.BetaTool.InputSchema }], tool_choice: { type: 'auto' as const } }
        : {}),
      // Si les filtres de sécurité refusent la demande, Anthropic la confie à un autre modèle.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
  let res: Anthropic.Beta.BetaMessage;
  try {
    try {
      res = await ask(tooLarge.has(id));
    } catch (e) {
      if (!(e instanceof Anthropic.BadRequestError) || !/grammar is too large/i.test(e.message) || tooLarge.has(id)) throw e;
      tooLarge.add(id);
      res = await ask(true);
    }
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw providerError('providerAuth', 'Claude', e);
    if (e instanceof Anthropic.RateLimitError) throw providerError('providerRateLimit', 'Claude', e);
    if (e instanceof Anthropic.APIError) throw providerError('providerFailed', 'Claude', e);
    throw e;
  }
  if (res.stop_reason === 'refusal') throw providerError('refused', 'Claude');
  if (res.stop_reason === 'max_tokens') throw providerError('providerFailed', 'Claude', new Error('réponse tronquée'));
  console.log(`Claude ${res.model} : ${res.usage.input_tokens} jetons lus, ${res.usage.output_tokens} écrits`);
  const tool = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use' && b.name === TOOL);
  if (tool) return tool.input;
  const text = res.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text;
  if (!text) throw providerError('providerFailed', 'Claude', new Error('réponse vide'));
  // Sans grammaire, le modèle peut entourer le JSON de texte : on garde l'objet.
  const json = tooLarge.has(id) ? text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1) : text;
  try {
    return JSON.parse(json);
  } catch (e) {
    throw providerError('providerFailed', 'Claude', e);
  }
}
