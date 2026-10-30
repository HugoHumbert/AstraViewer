import { jsonSchema, sanitize, type ObjectSpec } from '../shared/spec.ts';
import { claudeChat, claudeStatus } from './claude.ts';
import { openaiChat, openaiStatus } from './openai.ts';
import { HISTORY_LENGTH, type GenerateRequest, type GenerateResponse, type LlmStatus, type PullProgress } from '../shared/registry.ts';

const OLLAMA_URL = process.env.OLLAMA_URL ?? 'http://localhost:11434';
const OLLAMA_DEFAULT_MODEL = process.env.OLLAMA_MODEL ?? 'qwen3:14b';
/** Modèle proposé à l'installation quand Ollama n'en a aucun (le seul que l'application installe). */
export const RECOMMENDED_MODEL = { model: process.env.OLLAMA_RECOMMENDED ?? 'qwen3:8b', sizeGb: 5.2 };

/** Conseils de direction artistique propres à chaque type d'objet. */
const HINTS: Record<string, string> = {
  planet: `Art direction hints:
- Realism first: natural, slightly desaturated tones and dark deep oceans, unless the user asks for vivid or alien colors.
- Only use features the description implies: no craters, lava or rings unless asked or typical for that kind of world.
- Earth-like: terrestrial, ocean.level ~0.6, blue atmosphere, clouds coverage ~0.5, green/brown land, small polar caps.
- Desert world: ocean.level 0, sand/ochre colors for lowland, dry, highland; moisture low; thin orange or pale atmosphere; few clouds.
- Ice world: ice.caps 0.8-1, pale blue/white colors, thin pale atmosphere.
- Lava / volcanic world: lava.amount 0.5-0.9, very dark rock colors (near black, dark grey, dark red), ocean.level 0 or low, thin reddish or no atmosphere, clouds low and greyish (ash).
- Moon or airless rock: craters 0.4-0.9, ocean.level 0, atmosphere disabled, clouds coverage 0, greys or browns, ice.caps 0.
- Ocean world: ocean.level 0.9-1, few islands, thick clouds.
- Gas giant: kind gas (the clouds and storms groups do not apply: use gasStorms), atmosphere enabled with thickness 0.02-0.05 tinted like the bands, a harmonious 3-color band palette; rings optional. gasStorms: count 1-5 typical, great 1-2 for a Jupiter-like spot (0 = none), white ovals (#ece6da) or dark storms for variety.
- Ringed planets: rings.enabled true, inner 1.3-1.6, outer 2.0-2.8.
- Land distribution: terrain.north (+1 north, -1 south) and terrain.equator (+1 equatorial belt, -1 polar continents) when the user describes where continents are.
- Clouds: clouds.equator (+1 equatorial, -1 polar) and clouds.bands (Earth-like latitude bands ~0.3-0.6). Storms: storms.count 1-3 for a few hurricanes, 6-12 for a stormy world; storms.latitude 10-30 tropical, 60-80 polar; storms need some cloud coverage to show well.
- Asymmetric ice: ice.balance (+1 only north cap, -1 only south cap).
- Inhabited worlds: cities.amount 0.2-0.5 (Earth ~0.3), up to 1 for a city-planet; uninhabited: 0.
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
- Temperature drives the color: red dwarf 2800-3500, orange 4000-5000, Sun-like 5500-6000, white 7500-10000, blue 15000-40000. Keep look.tint #ffffff unless the user asks for an unnatural color (a vivid tint replaces the physical color).
- Red dwarfs: small, many spots, active flares. Giants and supergiants: big cellSize (2-3), large corona.
- A calm, realistic star: streamers 0.3-0.5, prominences 0.2-0.4, eruptions.count 2-3, glow 0.4-0.8, spikes 0, streak 0.
- Solar flares / eruptions / active or angry star: eruptions.count 5-10, height 0.5-1, flash 0.7-1; a quiet star: eruptions.count 0-1.
- Cinematic sci-fi look: glow around 1, optional spikes 4 or 6, optional anamorphic streak 0.3-0.6.`;

HINTS.galaxy = `Art direction hints:
- Milky Way / Andromeda look: shape barred or spiral, 2 arms (4 for a flocculent look), twist 0.5-0.7, core size 0.3, dust 0.6, nebulae 0.5.
- Whirlpool (M51) look: spiral, 2 arms, twist 0.4, contrast 0.9, chaos 0.2, strong blue arms and pink nebulae.
- Sombrero look: spiral seen edge-on (orientation.tilt 5-10), big bright core (size 0.6+), dust 1.
- Elliptical: shape elliptical, warm yellow-orange old stars, no arms.
- Colors stay natural unless asked: arms blue-white, core warm yellow, nebulae pink.`;

HINTS.blackhole = `Art direction hints:
- Interstellar (Gargantua) look: disk temperature 4000-5000, doppler 0-0.2, tilt 3-10 (nearly edge-on view), turbulence 0.4-0.6, no jets.
- Physically accurate look: doppler 1, redshift 1, lensing 1.
- Quasar / active galactic nucleus: very hot disk (15000-30000), high brightness, jets enabled.
- Quiet or dormant black hole: disk disabled or very faint; the lensing of the background stars is what shows it.
- Keep lensing at 1 unless the user explicitly wants an exaggerated or weaker effect.`;

HINTS.asteroids = `Art direction hints:
- This is an environment the viewer is INSIDE and flies through, not an object seen from outside.
- Inside an asteroid belt: shape belt, spacing 6-12, sizeMax 2-5, mostly dark grey-brown rock, ice 0-0.1, metal 0.05-0.15, some haze.
- Dense, claustrophobic field to dodge through: shape field, spacing 3-5, sizeMax 1.5-3, haze 0.4-0.6.
- Lonely, sparse rocks in deep space: spacing 25-50, dust low, haze low.
- Icy ring or Kuiper-like belt: ice 0.6-1, pale blue-white colors, bright dust.
- Mining or debris cluster: shape cluster, metal 0.3-0.6, clumping high.
- Keep sizeMax well below spacing and sizeMin well below sizeMax.`;

HINTS.station = `Art direction hints:
- A space station in orbit, seen from outside. Realistic stations (ISS, Mir, Tiangong): shape modular, fantasy 0-0.15, white/light grey hull, gold foil accents (#c49a45), big solar arrays (solar 0.7-1), radiators 0.5+, glow 0, few windows (0.1-0.3).
- 2001 / von Braun wheel: shape wheel, rings 1-2, arms 3-6, fantasy 0.1-0.3, spin 0.3-0.6, windows 0.5-0.8.
- Huge space colony (O'Neill, Interstellar's Cooper Station): shape cylinder, sizeM 8000-30000, rings 1-2, arms 3, windows 0.6+.
- Sci-fi hub, Mass Effect or Star Citizen feel: shape spire or sphere, fantasy 0.5-0.9, darker or colored hull, strong accent color, glow 0.3-0.7 with a cyan, orange or purple glowColor, hangar true, docks 4-8.
- Military or sinister station: dark grey hull (#3c4047), red glow, few windows, fantasy 0.6+.
- Old, abandoned or derelict station: wear 0.8-1, windows 0-0.05, glow 0, beacons false, spin 0.
- complexity 0.2-0.4 for a clean, simple look, 0.6-0.9 for a dense, detailed one.`;

function systemPrompt(spec: ObjectSpec): string {
  return `You are the art director of AstraViewer, a tool that creates realistic yet artistic space scenery, in the visual style of Mass Effect and Star Citizen.
You translate a description into the parameters of a procedural generator of type "${spec.type}" (${spec.label}).
Answer with a JSON object { "name": string, "params": object } that follows this JSON schema for "params" (every field required, every number within bounds, colors as "#rrggbb"):
${JSON.stringify(jsonSchema(spec))}

${HINTS[spec.type] ?? ''}

"name" is a short evocative name for the object, in the language of the user's request, unless the user gives one.`;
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

/** Fiche envoyée à l'IA : sans la donnée hors curseurs (les lunes d'une planète), qu'elle ne modifie pas. */
function visibleParams(spec: ObjectSpec, params: Record<string, unknown>) {
  if (!spec.extra) return params;
  const { [spec.extra.key]: _hidden, ...rest } = params;
  return rest;
}

function userPrompt(spec: ObjectSpec, req: GenerateRequest): string {
  if (!req.current) return `Create: ${req.prompt}`;
  return `Current object "${req.current.name}":
${JSON.stringify(visibleParams(spec, req.current.params))}

${historyText(req.history)}
Modify it according to this request. The request may describe a completely different planet: then change whatever is needed, including the kind.
For small adjustments, keep every other parameter unchanged.
${req.nameIsPlaceholder ? 'The current name is a placeholder: give the object an evocative name matching the result, in the language of the request.' : 'Keep the name unless asked to rename it.'}
Request: ${req.prompt}`;
}

function responseSchema(spec: ObjectSpec) {
  return {
    type: 'object',
    properties: { name: { type: 'string' }, params: jsonSchema(spec) },
    required: ['name', 'params'],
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
      options: { temperature },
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

export async function generate(spec: ObjectSpec, req: GenerateRequest): Promise<GenerateResponse> {
  const raw = (await llmChat(req.provider, req.model, systemPrompt(spec), userPrompt(spec, req), responseSchema(spec), req.current ? 0.3 : 0.8)) as {
    name?: unknown;
    params?: unknown;
  };
  const params = sanitize(spec, raw.params);
  // La donnée hors curseurs (les lunes) n'est pas montrée à l'IA : on garde celle de l'objet modifié.
  if (spec.extra && req.current) params[spec.extra.key] = sanitize(spec, req.current.params)[spec.extra.key];
  // Les modèles choisissent presque toujours les mêmes graines : on en tire une vraie pour un nouvel objet.
  if ((!req.current || req.randomizeSeed) && 'seed' in params) params.seed = Math.floor(Math.random() * 100000);
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : (req.current?.name ?? spec.label);
  return { name, params };
}
