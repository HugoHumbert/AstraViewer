import { defaults, jsonSchema, sanitize, type ObjectSpec, type Params } from '../shared/spec.ts';
import { planetSpec, type PlanetParams } from '../shared/planet.ts';
import { MAX_MOONS, MOON_STYLES, moonName, moonsFromRequest, type Moon, type MoonRequest } from '../shared/moons.ts';
import { claudeChat, claudeStatus } from './claude.ts';
import { openaiChat, openaiStatus } from './openai.ts';
import { HISTORY_LENGTH, type GenerateRequest, type GenerateResponse, type LlmStatus, type PullProgress } from '../shared/registry.ts';

// `globalThis.process?.env` : ce module tourne aussi dans le navigateur (version statique, sans serveur).
const env = globalThis.process?.env ?? {};
const OLLAMA_URL = env.OLLAMA_URL ?? 'http://localhost:11434';
const OLLAMA_DEFAULT_MODEL = env.OLLAMA_MODEL ?? 'qwen3:14b';
/**
 * Contexte demandé à Ollama (jetons lus + écrits). Sans lui, Ollama prend son défaut (4096) et **tronque en
 * silence** un prompt plus long : celui d'une planète fait ≈ 6500 jetons (consignes, ~100 réglages décrits, fiche
 * actuelle) et l'IA n'en lisait que 2050, sans la plupart des consignes (constaté le 2026-12-03 : « atmosphère
 * verte, océans verts, prairies bleues » ne changeait presque rien). ≈ 2 Go de mémoire graphique de plus pour
 * qwen3:8b. Vérifié par un test : la marge doit couvrir le plus long prompt et la réponse.
 */
export const OLLAMA_CONTEXT = Number(env.OLLAMA_NUM_CTX) || 16384;
/** Modèle proposé à l'installation quand Ollama n'en a aucun (le seul que l'application installe). */
export const RECOMMENDED_MODEL = { model: env.OLLAMA_RECOMMENDED ?? 'qwen3:8b', sizeGb: 5.2 };

/** Conseils de direction artistique propres à chaque type d'objet. */
const HINTS: Record<string, string> = {
  planet: `Art direction hints:
- Realism first: natural, slightly desaturated tones and dark deep oceans, unless the user asks for vivid or alien colors or names colors.
- Where things are: grasslands, prairies, plains and meadows are land.lowland (land.forest only for forests); the color of the atmosphere or the sky is atmosphere.color. Clouds keep their color unless the request talks about clouds.
- Only use features the description implies: no craters, lava or rings unless asked or typical for that kind of world.
- Earth-like: terrestrial, ocean.level ~0.6, blue atmosphere, clouds coverage ~0.5, green/brown land, land.forests ~0.5 with a dark green land.forest, small polar caps.
- Forests: land.forests 0.8-1 for jungle or forest worlds; 0 for deserts, ice, lava, barren or airless worlds.
- Desert world: ocean.level 0, sand/ochre colors for lowland, dry, highland; moisture low; land.forests 0; thin orange or pale atmosphere; few clouds.
- Ice world: ice.caps 0.8-1, pale blue/white colors, thin pale atmosphere.
- Lava / volcanic world: lava.amount 0.5-0.9, very dark rock colors (near black, dark grey, dark red), ocean.level 0 or low, thin reddish or no atmosphere, clouds low and greyish (ash).
- Moon or airless rock: craters 0.4-0.9, ocean.level 0, atmosphere disabled, clouds coverage 0, greys or browns, ice.caps 0.
- Ocean world: ocean.level 0.9-1, few islands, thick clouds.
- Gas giant: kind gas (the clouds and storms groups do not apply: use gasStorms), atmosphere enabled with thickness 0.02-0.05 tinted like the bands, a harmonious 3-color band palette; rings optional. gasStorms: count 1-5 typical, great 1-2 for a Jupiter-like spot (0 = none), white ovals (#ece6da) or dark storms for variety.
- Ringed planets: rings.enabled true, inner 1.3-1.6, outer 2.0-2.8.
- Land distribution: terrain.north (+1 north, -1 south) and terrain.equator (+1 equatorial belt, -1 polar continents) when the user describes where continents are.
- Clouds: clouds.equator (+1 equatorial, -1 polar) and clouds.bands (Earth-like latitude bands ~0.3-0.6). Storms: storms.count 1-3 for a few hurricanes, 6-12 for a stormy world; storms.latitude 10-30 tropical, 60-80 polar; storms need some cloud coverage to show well.
- Asymmetric ice: ice.balance (+1 only north cap, -1 only south cap).
- Cap edges: ice.transition 0.4-0.7 for a natural fade (tundra, snow patches, pack ice), 0 for a sharp alien edge.
- Inhabited worlds: cities.amount 0.2-0.5 (Earth ~0.3), up to 1 for a city-planet; uninhabited: 0. cities.metro for the weight of the big metropolises.
- Gas giants: cities.amount 0 unless the user asks for floating cities (then 0.2-0.6: scattered glowing clusters drifting in the clouds).
- Craters: terrain.craters with terrain.craterSize (0.3 small pits, 3 giant basins).
- Multiple rings: rings.count 2-4 with rings.separation; rings.tiltSpread only for explicit fantasy requests.
- Alien worlds may use unusual palettes (purple vegetation, teal oceans, pink skies) but keep them harmonious and cinematic.
- Fields of groups that do not apply (e.g. gas group for a terrestrial planet) must still be filled with reasonable values.`,
};

HINTS.skybox = `Art direction hints:
- A skybox is the distant background of a space scene: stars, the band of our galaxy (milky way), nebulae, distant galaxies.
- Keep background near black. Stars: density 0.2-0.35 usually; 0.5+ only for very rich skies or near a galactic core.
- Colors the user names come first: "a red nebula" means color1, color2 and color3 all in reds, pinks or oranges (e.g. #c8325a, #8a1f3c, #ff7a4a), no teal or blue. Only when no color is given: emission nebulae are red/pink hydrogen with teal oxygen (#2fb8a8) and gold cores; reflection nebulae are blue (#3a5bd9); dark nebulae use high dust.
- A requested nebula is never below amount 0.3 (it would not be visible). One nebula on an otherwise dark or empty sky: nebula amount 0.35-0.5, brightness 0.7-1; amount 0.7+ fills the whole sky with gas.
- Cinematic sci-fi skies (Mass Effect, Star Citizen) favor one or two strong nebula colors with contrast, wisps 0.4-0.7, some dust.
- If the user wants an empty, lonely sky: nebula amount 0, milky way intensity low.
- Milky way intensity 0 if the description does not mention a galaxy band and wants a clean sky.
- Distant galaxies (galaxies.count): 0 unless the description mentions galaxies; they are bright blobs.
- Almost no stars / starless / empty sky: stars.density 0.02-0.08, milky way intensity 0, galaxies.count 0.`;

HINTS.star = `Art direction hints:
- Temperature drives the color: red dwarf 2800-3500, orange 4000-5000, Sun-like 5500-6000, white 7500-10000, blue 15000-40000. look.tint replaces the physical color: a new star starts golden (#ffc46b). When the user asks for a star type, a temperature or a color (red dwarf, blue giant, white star...), set look.tint to #ffffff so the temperature color shows, or to the asked color if no temperature fits; otherwise keep the current tint.
- Red dwarfs: small, many spots, active flares. Giants and supergiants: big cellSize (2-3), large corona.
- A calm, realistic star: streamers 0.3-0.5, prominences 0.2-0.4, eruptions.count 2-3.
- Solar flares / eruptions / active or angry star: eruptions.count 5-10, height 0.5-1, flash 0.7-1; a quiet star: eruptions.count 0-1.`;

HINTS.galaxy = `Art direction hints:
- Milky Way / Andromeda look: shape barred or spiral, 2 arms (4 for a flocculent look), twist 0.5-0.7, core size 0.3, dust 0.6, nebulae 0.5.
- Whirlpool (M51) look: spiral, 2 arms, twist 0.4, contrast 0.9, chaos 0.2, strong blue arms and pink nebulae.
- Sombrero look: spiral seen edge-on (orientation.tilt 5-10), big bright core (size 0.6+), dust 1.
- Elliptical: shape elliptical, warm yellow-orange old stars, no arms.
- Colors stay natural unless asked: arms blue-white, core warm yellow, nebulae pink.`;

HINTS.blackhole = `Art direction hints:
- Interstellar (Gargantua) look: disk temperature 4000-5000, doppler 0-0.2, tilt 3-10, pitch 0-10 (nearly edge-on view), turbulence 0.4-0.6, no jets.
- Physically accurate look: doppler 1, redshift 1, lensing 1.
- Quasar / active galactic nucleus: very hot disk (15000-30000), high brightness, jets enabled.
- Quiet or dormant black hole: disk disabled or very faint; the lensing of the background stars is what shows it.
- Keep lensing at 1 unless the user explicitly wants an exaggerated or weaker effect.
- Turbulent, churning, rough or disturbed disk (Gargantua close up): disk.perturbation 0.4-0.8, perturbationSize 0.6-1.5; perturbationExtent 1 for the whole disk, or 0.2-0.5 with perturbationAngle and perturbationDistance for one region; otherwise keep disk.perturbation 0.`;

HINTS.asteroids = `Art direction hints:
- This is an environment the viewer is INSIDE and flies through, not an object seen from outside.
- Inside an asteroid belt: shape belt, spacing 6-12, sizeMax 2-5, mostly dark grey-brown rock, ice 0-0.1, metal 0.05-0.15, some haze.
- Dense, claustrophobic field to dodge through: shape field, spacing 3-5, sizeMax 1.5-3, haze 0.4-0.6.
- Lonely, sparse rocks in deep space: spacing 25-50, dust low, haze low.
- Icy ring or Kuiper-like belt: ice 0.6-1, pale blue-white colors, bright dust.
- Mining or debris cluster: shape cluster, metal 0.3-0.6, clumping high.
- Keep sizeMax well below spacing and sizeMin well below sizeMax.`;

/**
 * Mots entiers, accents compris (la frontière \b de JavaScript ignore les lettres accentuées :
 * « éclaire » n'était pas reconnu).
 */
export function wordsRegex(words: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}])(${words.join('|')})(?![\\p{L}])`, 'iu');
}

/** Une demande qui parle des lunes (sinon, la liste actuelle est gardée quoi que réponde le modèle). */
const MOON_WORDS = wordsRegex(['lunes?', 'satellites?', 'moons?', 'moonless']);
/** Plus aucune lune (« sans lune », « retire les lunes ») : les petits modèles gardaient la liste. */
const NO_MOON_WORDS = wordsRegex([
  '(sans|aucune|pas de|plus de) (lunes?|satellites?)',
  '(retir|enl[eè]v|supprim|ôt|ot)\\p{L}* (toutes )?(les|ses) (lunes|satellites)',
  '(no|without) (moons?|satellites?)', 'moonless',
  '(remov|delet)\\p{L}* (all )?(the |its )?(moons|satellites)',
]);

/**
 * Couleurs nommées dans la demande : elles l'emportent sur le réalisme (« océans verts » donnait du turquoise,
 * « prairies bleues » du bleu-vert : qwen3:8b, 2026-12-03).
 */
const COLOR_RULE = `Colors named in the request win over realism and over the current colors: give each named element a clearly recognizable hue of that color (green = clearly green, not teal; blue = clearly blue, not cyan or teal); only its lightness may follow the art direction (deep oceans stay darker than shallow water).`;

/** Règle des noms (demande d'Hugo : un nom propre, pas une description). */
const NAME_RULE = `"name" is a proper name, ideally a single word, that sounds like the name of a real celestial body: a new invented word (unusual syllables, never a common English word), a word borrowed from a foreign or ancient language, or a catalog designation in the style of real catalogs (a survey name or letters, a number, and a letter for a planet). Never a description or an adjective phrase such as "Blue ocean world" or "Planète rouge". If the user gives a name, use it.`;

/** Lunes proches d'une planète : demandées par prompt, construites par le serveur. */
const MOONS_RULE = `"moons" are the planet's close moons. Use action "keep" (and an empty list) whenever the request does not talk about moons.
Use action "set" only when the request adds, removes or changes moons; "list" is then the complete new list (at most ${MAX_MOONS}): keep the exact names of the current moons that stay, add the new ones, leave out the removed ones.
Count exactly: "with a moon" = 1 moon, "two moons" = 2 moons; "add a moon" = the current moons plus 1; "remove the moons" or "no moon" = empty list.
Moon style: barren (grey dust and craters, like our Moon), rocky (dark grey rock), icy (pale ice with brown cracks, like Europa), rust (reddish brown), sulfur (yellow with volcanoes, like Io).
radiusKm: our Moon 1737 (a typical large moon), Europa 1560, Io 1820, a small moon 200-600; never more than the planet radius.
Moon names: the planet name followed by a Roman numeral (I, II, III...), unless the user names the moon. The numeral is only for moons: never add one to the planet name.`;

const moonsSchema = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['keep', 'set'] },
    list: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, style: { type: 'string', enum: [...MOON_STYLES] }, radiusKm: { type: 'number' } },
        required: ['name', 'style', 'radiusKm'],
        additionalProperties: false,
      },
    },
  },
  required: ['action', 'list'],
  additionalProperties: false,
};

function systemPrompt(spec: ObjectSpec): string {
  return `You are the art director of AstraViewer, a tool that creates realistic yet artistic space scenery, in the visual style of Mass Effect and Star Citizen.
You translate a description into the parameters of a procedural generator of type "${spec.type}" (${spec.label}).
Answer with a JSON object { "name": string, "params": object${spec.type === 'planet' ? ', "moons": object' : ''} } that follows this JSON schema for "params" (every field required, every number within bounds, colors as "#rrggbb"):
${JSON.stringify(jsonSchema(spec))}

${HINTS[spec.type] ?? ''}

${COLOR_RULE}

${NAME_RULE}${spec.type === 'planet' ? `\n\n${MOONS_RULE}` : ''}`;
}

/** Prompts précédents, pour comprendre « encore », « plus », « non, l'inverse » (vide sans historique). */
export function historyText(history: unknown): string {
  const items = (Array.isArray(history) ? history : [])
    .filter((h): h is string => typeof h === 'string' && !!h.trim())
    .slice(-HISTORY_LENGTH)
    .map((h) => `- ${h.trim().slice(0, 500)}`);
  return items.length
    ? `Earlier requests on this object, oldest first (already applied: the current state includes them):\n${items.join('\n')}\n` +
        'They only help to understand what the new request refers to (after "make the rings wider", "even more" means ' +
        '"make the rings even wider"). Apply the new request itself, as a clearly visible change.\n\n'
    : '';
}

/**
 * Fiche envoyée à l'IA : sans la donnée hors curseurs (les lunes d'une planète) ni les données cachées
 * (retouches peintes : des milliers de nombres, payés à chaque prompt), qu'elle ne modifie pas.
 */
export function visibleParams(spec: ObjectSpec, params: Record<string, unknown>) {
  const hidden = new Set([...(spec.extra ? [spec.extra.key] : []), ...(spec.data ?? []).map((d) => d.key)]);
  return Object.fromEntries(Object.entries(params).filter(([k]) => !hidden.has(k)));
}

/**
 * Demande dont la fiche actuelle est validée et le nom borné. Le client n'est jamais cru sur parole :
 * une fiche brute portait n'importe quel texte, de n'importe quelle taille, jusqu'au prompt (et, sur le
 * service en ligne, jusqu'à la facture de l'IA fournie). Validée, elle a la forme et la taille de sa spécification.
 */
export function trustedRequest(spec: ObjectSpec, req: GenerateRequest): GenerateRequest {
  const c = req.current as { name?: unknown; params?: unknown } | undefined;
  if (!c || typeof c !== 'object') return { ...req, current: undefined };
  const name = typeof c.name === 'string' ? c.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  return { ...req, current: { name: name || spec.label, params: sanitize(spec, c.params) } };
}

/** Lunes actuelles telles que l'IA les voit : nom, aspect, rayon. */
function moonsText(spec: ObjectSpec, req: GenerateRequest): string {
  if (spec.type !== 'planet' || !req.current) return '';
  const moons = (req.current.params as unknown as PlanetParams).moons;
  const list = moons.map((m) => ({ name: m.name, style: m.style ?? 'barren', radiusKm: m.params.radiusKm }));
  return `Current moons: ${list.length ? JSON.stringify(list) : 'none'}\n`;
}

function userPrompt(spec: ObjectSpec, req: GenerateRequest): string {
  if (!req.current) return `Create: ${req.prompt}`;
  return `Current object "${req.current.name}":
${JSON.stringify(visibleParams(spec, req.current.params))}
${moonsText(spec, req)}

${historyText(req.history)}
Modify it according to this request. The request may describe a completely different planet: then change whatever is needed, including the kind.
For small adjustments, keep every other parameter unchanged.
${req.nameIsPlaceholder ? 'The current name is a placeholder: give the object a proper name (see the rule for "name").' : 'Keep the name unless asked to rename it.'}
Request: ${req.prompt}`;
}

/**
 * Schéma de la réponse ; `keys` = seulement ces champs racine et rubriques de la fiche (second temps d'une
 * retouche par Ollama, voir `twoSteps`).
 */
function responseSchema(spec: ObjectSpec, keys?: string[]) {
  const full = jsonSchema(spec) as { properties: Record<string, object>; required: string[] };
  const params = keys
    ? { ...full, properties: Object.fromEntries(keys.map((k) => [k, full.properties[k]])), required: keys }
    : full;
  return {
    type: 'object',
    properties: { name: { type: 'string' }, params, ...(spec.type === 'planet' ? { moons: moonsSchema } : {}) },
    required: ['name', 'params', ...(spec.type === 'planet' ? ['moons'] : [])],
    additionalProperties: false,
  };
}

// ---------------------------------------------------------------- Ollama

async function ollamaModels(): Promise<string[]> {
  const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(`Ollama a répondu ${res.status}`);
  const data = (await res.json()) as { models: { name: string }[] };
  return data.models.map((m) => m.name);
}

/** Appel à Ollama avec une sortie JSON imposée par un schéma. */
async function ollamaChat(model: string, system: string, user: string, schema: object, temperature: number): Promise<unknown> {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      format: schema,
      options: { temperature, num_ctx: OLLAMA_CONTEXT },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Ollama : ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { message: { content: string } };
  return JSON.parse(data.message.content);
}

/**
 * Appel au fournisseur choisi, sortie JSON imposée par le schéma. La température ne sert qu'à
 * Ollama : les modèles hébergés récents la refusent (ils règlent eux-mêmes leur créativité).
 */
export function llmChat(provider: string, model: string, system: string, user: string, schema: object, temperature: number): Promise<unknown> {
  switch (provider) {
    case 'ollama':
      return ollamaChat(model, system, user, schema, temperature);
    case 'claude':
      return claudeChat(model, system, user, schema);
    case 'openai':
      return openaiChat(model, system, user, schema);
    default:
      throw Object.assign(new Error(`Fournisseur inconnu : ${provider}`), { status: 400 });
  }
}

/** Installation d'un modèle par Ollama : progression lue ligne par ligne. */
export async function* ollamaPull(model: string): AsyncGenerator<PullProgress> {
  const res = await fetch(`${OLLAMA_URL}/api/pull`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, stream: true }),
  });
  if (!res.ok || !res.body) throw new Error(`Ollama a répondu ${res.status}`);
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as PullProgress;
  }
  if (buffer.trim()) yield JSON.parse(buffer) as PullProgress;
}

// ----------------------------------------------------------------

export async function llmStatus(): Promise<LlmStatus> {
  const providers: LlmStatus['providers'] = [];
  try {
    const models = await ollamaModels();
    const preferred = [OLLAMA_DEFAULT_MODEL, RECOMMENDED_MODEL.model].find((m) => models.includes(m));
    providers.push({
      id: 'ollama',
      label: 'Ollama (local)',
      available: models.length > 0,
      models,
      defaultModel: preferred ?? models[0] ?? null,
      ...(models.length ? {} : { reason: 'noModel' as const, install: RECOMMENDED_MODEL }),
    });
  } catch (e) {
    providers.push({ id: 'ollama', label: 'Ollama (local)', available: false, models: [], defaultModel: null, error: (e as Error).message, reason: 'offline' });
  }
  // IA hébergées : disponibles dès qu'une clé est configurée (aucun appel réseau, rien n'est facturé).
  providers.push(claudeStatus(), openaiStatus());
  return { providers };
}

/**
 * Champs absents de la réponse repris de la fiche actuelle (récursivement). Sans grammaire imposée
 * (schéma trop gros pour Claude, voir `claude.ts`), un modèle peut oublier un champ : en retouche, il
 * doit garder sa valeur, pas revenir à celle par défaut.
 */
export function keepMissing(answer: unknown, current: unknown): unknown {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(current)) return answer === undefined ? current : answer;
  if (!isObj(answer)) return answer === undefined ? current : answer;
  const out: Record<string, unknown> = { ...answer };
  for (const [k, v] of Object.entries(current)) out[k] = k in answer ? keepMissing(answer[k], v) : v;
  return out;
}

/** Premier temps d'une retouche : le plan et les rubriques qu'il touche, sans encore écrire de valeur. */
const PLAN_STEP = `Step 1 of 2. Do not write the parameters yet.
Write "plan": one item per parameter that must change, as "group.field: what it becomes", in words, with the strength the request asks for ("a little" = a small step, "much" = a big one). Cover every part of the request. Never list a parameter that keeps its current value.
Then "groups": the top-level keys of "params" (groups or root fields) that those items belong to.`;

/** Second temps : seulement les rubriques choisies, complètes, avec le plan sous les yeux. */
function writeStep(plan: string[], keys: string[]): string {
  return `Step 2 of 2. Your plan:
${plan.map((s) => `- ${s}`).join('\n') || '- (no change)'}
Write "params" with only ${keys.join(', ')}, complete: apply every item of the plan and keep the other fields unchanged.`;
}

/**
 * Rubriques du second temps : celles que le plan nomme (« atmosphere.color: … »), **dans l'ordre du plan** ;
 * à défaut, la liste `groups` du modèle ; à défaut, toute la fiche. qwen3:8b ajoutait à `groups` des rubriques
 * sans rapport (bandes gazeuses pour une planète tellurique) et, dans l'ordre du schéma, l'atmosphère venait en
 * dernier : il la recopiait bleue alors que son plan la disait verte (signalé par Hugo, 2026-12-03).
 */
export function pickedKeys(keys: string[], plan: string[], groups: unknown): string[] {
  const named: string[] = [];
  for (const item of plan) {
    const key = /^\s*([A-Za-z]+)/.exec(item)?.[1];
    if (key && keys.includes(key) && !named.includes(key)) named.push(key);
  }
  if (named.length) return named;
  const asked = Array.isArray(groups) ? groups : [];
  const chosen = keys.filter((k) => asked.includes(k));
  return chosen.length ? chosen : keys;
}

/**
 * Retouche par Ollama en deux temps. En un seul, le modèle réécrivait les ~100 réglages d'une planète : il
 * changeait les premières rubriques concernées puis recopiait la fiche, et oubliait les suivantes
 * (« atmosphère verte, océans verts, prairies bleues » : atmosphère restée bleue 5 fois sur 6, qwen3:14b 1/5 en
 * 13 s). D'abord le plan et les rubriques touchées, puis seulement ces rubriques : 5/5 en 5,5 s (2026-12-03).
 * Même message système aux deux appels : Ollama réutilise le début déjà lu.
 */
async function twoSteps(spec: ObjectSpec, req: GenerateRequest): Promise<unknown> {
  const system = systemPrompt(spec);
  const user = userPrompt(spec, req);
  const keys = Object.keys((jsonSchema(spec) as { properties: object }).properties);
  const planSchema = {
    type: 'object',
    properties: { plan: { type: 'array', items: { type: 'string' }, maxItems: 16 }, groups: { type: 'array', items: { enum: keys } } },
    required: ['plan', 'groups'],
    additionalProperties: false,
  };
  const first = (await llmChat(req.provider, req.model, system, `${user}\n\n${PLAN_STEP}`, planSchema, 0.3)) as { plan?: unknown; groups?: unknown };
  const plan = (Array.isArray(first.plan) ? first.plan : []).filter((s): s is string => typeof s === 'string').slice(0, 16).map((s) => s.slice(0, 200));
  const picked = pickedKeys(keys, plan, first.groups);
  return llmChat(req.provider, req.model, system, `${user}\n\n${writeStep(plan, picked)}`, responseSchema(spec, picked), 0.3);
}

export async function generate(spec: ObjectSpec, request: GenerateRequest): Promise<GenerateResponse> {
  const req = trustedRequest(spec, request);
  // Les IA hébergées réussissent en un seul temps (banc d'essai) : un appel payant de plus ne servirait à rien.
  const raw = (req.provider === 'ollama' && req.current
    ? await twoSteps(spec, req)
    : await llmChat(req.provider, req.model, systemPrompt(spec), userPrompt(spec, req), responseSchema(spec), req.current ? 0.3 : 0.8)) as {
    name?: unknown;
    params?: unknown;
    moons?: unknown;
  };
  const params = sanitize(spec, req.current ? keepMissing(raw.params, req.current.params) : raw.params);
  // La donnée hors curseurs n'est pas dans la fiche de l'IA : on garde celle de l'objet modifié.
  if (spec.extra && req.current) params[spec.extra.key] = req.current.params[spec.extra.key] as Params[string];
  // Données cachées (retouches peintes) : celles de l'objet modifié ; un nouvel objet n'en a pas.
  for (const d of spec.data ?? []) if (req.current) params[d.key] = req.current.params[d.key] as Params[string];
  // Les modèles choisissent presque toujours les mêmes graines : on en tire une vraie pour un nouvel objet.
  if ((!req.current || req.randomizeSeed) && 'seed' in params) params.seed = Math.floor(Math.random() * 100000);
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : (req.current?.name ?? spec.label);
  // Lunes d'une planète : la liste donnée par le modèle, si la demande en parle.
  if (spec.type === 'planet') params.moons = requestedMoons(params as unknown as PlanetParams, raw.moons, req.prompt, name) as unknown as Params[string];
  return { name, params };
}

/**
 * Lunes après une demande : celles de la fiche, sauf si la demande parle des lunes et que le modèle
 * donne une nouvelle liste (les petits modèles répondent parfois « set » sans raison).
 */
function requestedMoons(planet: PlanetParams, answer: unknown, prompt: string, planetName: string): Moon[] {
  if (NO_MOON_WORDS.test(prompt)) return [];
  const a = (answer && typeof answer === 'object' ? answer : {}) as { action?: unknown; list?: unknown };
  if (a.action !== 'set' || !Array.isArray(a.list) || !MOON_WORDS.test(prompt)) return planet.moons;
  const list = a.list
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
    .map((m) => ({ name: String(m.name ?? ''), style: m.style, radiusKm: Number(m.radiusKm) }) as MoonRequest);
  const base = sanitize(planetSpec, defaults(planetSpec)) as unknown as PlanetParams;
  // Nouvelle lune : nom de la planète et numéro romain, sauf si l'utilisateur l'a nommée.
  const named = (asked: string) => asked.trim().length > 1 && prompt.toLocaleLowerCase().includes(asked.trim().toLocaleLowerCase());
  return moonsFromRequest(planet, base, list, () => Math.floor(Math.random() * 100000), (taken, asked) => (named(asked) ? asked : moonName(planetName, taken)));
}
