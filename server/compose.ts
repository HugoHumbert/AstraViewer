import { VIEW_ELEMENT_TYPES, VIEW_LIMITS } from '../shared/view.ts';
import type { ComposeRequest, ComposeResponse, ComposedElement } from '../shared/registry.ts';
import { historyText, llmChat, wordsRegex } from './llm.ts';

/** Objets de la bibliothèque proposés à l'IA, par type. */
export type Catalog = Record<string, { id: string; name: string }[]>;

const SYSTEM = `You are the director of photography of AstraViewer, a tool that composes cinematic space scenes (Mass Effect, Star Citizen style).
You turn the user's description into a shot: a background skybox and up to ${VIEW_LIMITS.elements} elements placed on screen.

Screen coordinates (16:9 image):
- x: -1 = left edge, 0 = center, 1 = right edge. y: -1 = bottom edge, 0 = center, 1 = top edge. Values slightly beyond ±1 put the object partly out of frame.
- size: fraction of the IMAGE HEIGHT covered by the object's diameter. 0.03 = a distant dot, 0.15 = small, 0.35 = medium, 0.7 = "takes a large part of the screen", 1.2+ = huge, cropped by the frame.
Element types:
- planet: any planet or MOON (a moon is a small airless cratered planet, usually smaller and near its planet).
- star: a sun; it can light the scene (set lightFrom to its index). Stars are very bright: keep them small (0.03-0.2) unless asked.
- blackhole: at most one; its size is the whole accretion disk.
- galaxy: a whole galaxy seen from far away (spiral, barred, elliptical, irregular); its size is the galaxy's diameter. Usually distant and fairly small (0.1-0.5) unless asked, as a majestic backdrop.
- asteroids: an asteroid field AROUND the camera (environment); x, y, size are ignored. At most one.
For every element and for the skybox, choose ONE source:
- libraryId: an existing object from the user's library (exact id from the catalog), only when the request NAMES it;
- keep: index of an element of the current shot to keep as is (for modifications), else -1;
- description: otherwise, a precise English description of the object to create (colors, mood, features), for a separate generator.
Leave unused sources empty ("" or -1).
To change how an element LOOKS (for example "add rings to A", "make the moon redder", "more clouds"), reuse it (keep or libraryId) and write the change in "edit" as a short English instruction for the object generator. Use "edit" only for elements the request wants changed; otherwise "edit" = "". Moving or resizing on screen is not an edit (change x, y, size).
The skybox holds everything far away: stars, the milky way band and its bright core, distant galaxies, nebulae. A request about them (fewer stars, "no big bright spot", a red nebula) is a skybox change, never an edit of a planet or star.
Depth: every element's distance comes from its size on screen: a SMALLER element is FARTHER away. When the request puts an element behind another ("a planet behind the black hole", "a moon behind the planet"), set its "behind" to the index of the element in front (in this list); it will be made smaller and moved to be partly hidden by it. Otherwise "behind" = -1.
Composition: follow the user's placement words literally (left, right, top, "a large part of the screen"...). Otherwise use the rule of thirds, leave breathing room, avoid overlapping centers, put bigger objects in front.
Light: by default lightFrom = -1 and the light comes from light.azimuth (0 = from the camera, front-lit; 90 = from the right; -90 = from the left; 180 = backlit, only a rim of light) and light.elevation. Three-quarter light (azimuth 40-70 or -40 to -70) shows the objects best; light the main object from the side of the frame center (main object on the right of the frame: negative azimuth, from the left; on the left: positive azimuth), so its lit face is visible. Set lightFrom to a star's index only when the user asks for that star to light the scene. light.color = color of the light on the objects: #ffffff (neutral) unless the user asks for a colored light or a star of a clear color lights the scene (red dwarf: warm orange #ffb46b; Sun-like: #fff4e0; blue giant: cold blue #b8ccff).
Modifications: when there is a current shot, reuse EVERY current element the request does not ask to remove, with keep = its index (and adjust x, y, size only if asked), and keep the skybox (skybox.keep = true) unless the request is about the background.
"name" is a short evocative title of the shot, in the language of the user's request.`;

const source = {
  libraryId: { type: 'string', description: 'Exact id from the catalog, or ""' },
  keep: { type: 'integer', minimum: -1, maximum: VIEW_LIMITS.elements - 1, description: 'Index of a current element to keep, or -1' },
  description: { type: 'string', description: 'English description of a new object to create, or ""' },
  edit: { type: 'string', description: 'English instruction to change the look of a reused element, or ""' },
};

const SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    skybox: {
      type: 'object',
      properties: { ...source, keep: { type: 'boolean', description: 'Keep the current skybox' } },
      required: ['libraryId', 'keep', 'description', 'edit'],
    },
    elements: {
      type: 'array',
      maxItems: VIEW_LIMITS.elements,
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...VIEW_ELEMENT_TYPES] },
          label: { type: 'string', description: 'Short name of the element' },
          ...source,
          x: { type: 'number', minimum: -VIEW_LIMITS.x, maximum: VIEW_LIMITS.x },
          y: { type: 'number', minimum: -VIEW_LIMITS.y, maximum: VIEW_LIMITS.y },
          size: { type: 'number', minimum: VIEW_LIMITS.sizeMin, maximum: VIEW_LIMITS.sizeMax },
          behind: { type: 'integer', minimum: -1, maximum: VIEW_LIMITS.elements - 1, description: 'Index in this list of the element this one is behind (farther, partly hidden by it), or -1' },
        },
        required: ['type', 'label', 'libraryId', 'keep', 'description', 'edit', 'x', 'y', 'size', 'behind'],
      },
    },
    lightFrom: { type: 'integer', minimum: -1, maximum: VIEW_LIMITS.elements - 1 },
    camera: { type: 'object', properties: { fov: { type: 'number', minimum: 15, maximum: 100 } }, required: ['fov'] },
    light: {
      type: 'object',
      properties: {
        azimuth: { type: 'number', minimum: -180, maximum: 180 },
        elevation: { type: 'number', minimum: -80, maximum: 80 },
        color: { type: 'string', description: 'Light color #rrggbb' },
      },
      required: ['azimuth', 'elevation', 'color'],
    },
  },
  required: ['name', 'skybox', 'elements', 'lightFrom', 'camera', 'light'],
};

/** Mots qui désignent le fond dans une demande (on ne recrée la skybox d'une vue que s'ils apparaissent). */
const SKY_WORDS = wordsRegex(['fond', 'ciel', 'skybox', 'n[ée]buleuse\\p{L}*', 'voie lact[ée]e', '[ée]toiles', 'galaxies', 't[âa]ches? lumineuses?', 'background', 'sky', 'nebula\\p{L}*', 'milky way', 'backdrop', 'stars']);

/**
 * La demande nomme cet objet de la bibliothèque (son nom, ou tous ses mots significatifs). Sans cela, le
 * modèle prenait un objet « qui convient » et le retouchait (une Terre bleue rendue rouge) au lieu de
 * créer celui qui était décrit (signalé par Hugo).
 */
export function namesItem(prompt: string, name: string): boolean {
  // Mots entiers (un nom court comme « A » n'est pas « trouvé » dans « avec ») ; suite de mots du nom.
  const tokens = (x: string) => normalized(x).split(/[^a-z0-9]+/).filter(Boolean);
  const n = tokens(name);
  const p = tokens(prompt);
  if (n.length && p.some((_, i) => n.every((w, k) => p[i + k] === w))) return true;
  const w = words(name);
  return w.size > 0 && [...w].every((x) => words(prompt).has(x));
}

/** Noms des types d'éléments dans une demande (français et anglais). */
const TYPE_NOUNS: Record<string, string> = {
  planet: 'plan[èe]te|lune|planet|moon',
  star: '[ée]toile|soleil|star|sun',
  blackhole: 'trou noir|black hole',
  galaxy: 'galaxie|galaxy',
  asteroids: 'ast[ée]ro[ïi]des?|asteroids?',
  skybox: 'fond|ciel|skybox|background|sky|backdrop',
};

/**
 * La demande parle d'un NOUVEL élément de ce type (« une planète rouge », « a new star ») et non de
 * celui de la vue (« la planète ») : article indéfini ou « nouveau », « autre », jusqu'à deux mots
 * avant le nom.
 */
export function asksNew(prompt: string, type: string): boolean {
  const noun = TYPE_NOUNS[type];
  if (!noun) return false;
  return new RegExp(`(?<![\\p{L}])(un|une|a|an|des|nouvel\\p{L}*|nouveau|autre|another|new)\\s+(\\p{L}+\\s+){0,2}(${noun})(?![\\p{L}])`, 'iu').test(prompt);
}

/**
 * « A derrière B » : A plus petit que B (donc plus loin, la distance venant de la taille à l'écran) et
 * assez près de son centre pour être en partie caché. Le modèle donne seulement `behind` ; on ne lui
 * demande pas de faire ce calcul (il mettait la planète plus grande, donc devant). Coordonnées : x de
 * -1 à 1 sur la largeur, y de -1 à 1 sur la hauteur, size = diamètre / hauteur.
 */
export function enforceBehind(elements: { x: number; y: number; size: number }[], behind: number[], aspect = 16 / 9) {
  behind.forEach((j, i) => {
    const a = elements[i];
    const b = elements[j];
    if (!a || !b || i === j) return;
    a.size = Math.min(a.size, b.size * 0.6);
    // Distance des centres en unités de y (hauteur = 2) ; rayon de B dans ces unités = b.size.
    const dx = (a.x - b.x) * aspect;
    const dy = a.y - b.y;
    const d = Math.hypot(dx, dy);
    const max = b.size * 0.6;
    if (d > max) {
      a.x = b.x + (a.x - b.x) * (max / d);
      a.y = b.y + dy * (max / d);
    }
  });
}

/** Couleur #rrggbb. */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** Mots qui parlent de l'éclairage : s'ils sont absents, on choisit nous-mêmes le côté de la lumière. */
const LIGHT_WORDS = wordsRegex(['lumi[eè]re\\p{L}*', '[ée]clair\\p{L}*', 'soleil', 'contre-jour', 'ombre\\p{L}*', 'light\\p{L}*', 'lit', 'backlit', 'shadow\\p{L}*', 'sun']);
/** Mots qui parlent de la caméra : sinon une modification garde le champ de vision. */
const CAMERA_WORDS = wordsRegex(['cam[ée]ra', 'zoom\\p{L}*', 'champ de vision', 'focale', 'objectif', 'grand angle', 't[ée]l[ée]objectif', 'fov', 'lens', 'wide', 'telephoto', 'recul\\p{L}*', 'cadr\\p{L}*']);

/**
 * Côté de la lumière par défaut : depuis le centre du cadre vers l'objet principal (le plus grand),
 * pour que sa face éclairée soit visible. Ne s'applique que si la demande ne parle pas de lumière.
 */
export function defaultLightSide(prompt: string, azimuth: number, main: { x: number } | undefined): number {
  if (LIGHT_WORDS.test(prompt) || !main || Math.abs(main.x) < 0.15) return azimuth;
  const side = main.x > 0 ? -1 : 1; // objet à droite : lumière venant de la gauche
  const amount = Math.min(Math.max(Math.abs(azimuth), 35), 75);
  return side * amount;
}

/** Demande de remplacement : l'unique élément d'un type n'est alors pas repris d'office. */
const REPLACE_WORDS = wordsRegex(['remplac\\p{L}*', 'change\\p{L}*', 'nouvel\\p{L}*', 'nouveau', 'autre', 'diff[ée]rent\\p{L}*', 'replac\\p{L}*', 'new', 'another', 'swap\\p{L}*', 'instead']);

const words = (s: string) => new Set(s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2));

const normalized = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** Ressemblance de deux noms (mots communs ; nom identique pour les noms courts comme « A »). */
function similarity(a: string, b: string): number {
  if (a && normalized(a) === normalized(b)) return 1;
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size);
}

/**
 * Les petits modèles oublient souvent de réutiliser les éléments d'une vue modifiée : on retrouve
 * nous-mêmes, pour chaque élément proposé, l'élément actuel de même type au nom le plus proche.
 */
export function matchCurrent(
  proposed: { type: string; label: string; keep: number; libraryId: string; fresh?: boolean }[],
  current: { type: string; name: string }[],
  prompt = '',
): number[] {
  const replacing = REPLACE_WORDS.test(prompt);
  const fresh = (type: string) => replacing || asksNew(prompt, type);
  const used = new Set(proposed.map((p) => p.keep).filter((k) => k >= 0));
  return proposed.map((p) => {
    // `fresh` : nouvel objet décidé plus haut (la demande en décrit un autre), à ne pas rattacher.
    if (p.keep >= 0 || p.libraryId || p.fresh) return p.keep;
    let best = -1;
    let score = 0.5;
    current.forEach((c, i) => {
      if (used.has(i) || c.type !== p.type) return;
      const s = similarity(p.label, c.name);
      if (s >= score) { best = i; score = s; }
    });
    // Un seul élément de ce type de part et d'autre : c'est forcément lui (sauf demande de remplacement).
    // Pas si la demande parle d'un nouvel objet (« une planète rouge ») : sinon la planète de la vue
    // était reprise d'office au lieu d'en créer une (signalé par Hugo).
    if (best < 0 && !fresh(p.type)) {
      const sameType = current.map((c, i) => [c, i] as const).filter(([c, i]) => c.type === p.type && !used.has(i));
      if (sameType.length === 1 && proposed.filter((q) => q.type === p.type).length === 1) best = sameType[0][1];
    }
    if (best >= 0) used.add(best);
    return best;
  });
}

/**
 * Le modèle remplace parfois un élément de la vue par un objet de la bibliothèque alors que la demande
 * le désigne par son nom (« ajoute des anneaux à la planète A ») : si le libellé est celui d'un élément
 * actuel du même type et pas celui de l'objet de bibliothèque proposé, on reprend l'élément de la vue.
 */
export function preferCurrent<P extends { type: string; label: string; keep: number; libraryId: string }>(
  proposed: P[],
  current: { type: string; name: string }[],
  catalog: Catalog,
): P[] {
  return proposed.map((p) => {
    if (!p.libraryId) return p;
    const libName = catalog[p.type]?.find((i) => i.id === p.libraryId)?.name ?? '';
    if (similarity(p.label, libName) >= 0.5) return p;
    const named = current.some((c) => c.type === p.type && similarity(p.label, c.name) >= 0.5);
    return named ? { ...p, libraryId: '' } : p;
  });
}

function userMessage(req: ComposeRequest, catalog: Catalog): string {
  const lib = Object.entries(catalog)
    .filter(([, items]) => items.length)
    .map(([type, items]) => `${type}: ${items.map((i) => `${JSON.stringify(i.name)} (id ${i.id})`).join(', ')}`)
    .join('\n');
  const current = req.current
    ? `Current shot "${req.current.name}"${req.nameIsPlaceholder ? ' (placeholder name: give the shot a real title)' : ' (keep this name unless asked)'} — modify it, reusing elements with "keep":
skybox: ${JSON.stringify(req.current.skybox)}
elements:
${req.current.elements.map((e, i) => `  ${i}: ${e.type} ${JSON.stringify(e.name)} at x=${e.x.toFixed(2)} y=${e.y.toFixed(2)} size=${e.size.toFixed(2)}`).join('\n') || '  (none)'}
lightFrom: ${req.current.lightFrom}
camera fov: ${req.current.fov}
light: ${JSON.stringify(req.current.light ?? null)}`
    : 'There is no current shot: create a new one.';
  return `User library:\n${lib || '(empty)'}\n\n${current}\n\n${req.current ? historyText(req.history) : ''}Request: ${req.prompt}`;
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Vue actuelle telle que le client la décrit, ramenée à une forme sûre : types connus, nombres bornés,
 * textes courts, nombre d'éléments limité. Le client n'est jamais cru sur parole : une position qui
 * n'était pas un nombre faisait échouer la route, et des noms sans limite allaient jusqu'au prompt.
 */
export function trustedCurrent(input: unknown): ComposeRequest['current'] {
  if (!input || typeof input !== 'object') return undefined;
  const c = input as Record<string, unknown>;
  const id = (v: unknown) => str(v).slice(0, 80) || null;
  const elements = (Array.isArray(c.elements) ? c.elements : [])
    .slice(0, VIEW_LIMITS.elements)
    .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && VIEW_ELEMENT_TYPES.includes(e.type))
    .map((e) => ({
      type: e.type as string,
      name: str(e.name).slice(0, 80),
      x: num(e.x, -VIEW_LIMITS.x, VIEW_LIMITS.x, 0),
      y: num(e.y, -VIEW_LIMITS.y, VIEW_LIMITS.y, 0),
      size: num(e.size, VIEW_LIMITS.sizeMin, VIEW_LIMITS.sizeMax, 0.3),
      sourceId: id(e.sourceId),
    }));
  const l = (c.light && typeof c.light === 'object' ? c.light : null) as Record<string, unknown> | null;
  return {
    name: str(c.name).slice(0, 80),
    skybox: str(c.skybox).slice(0, 80),
    skyboxSourceId: id(c.skyboxSourceId),
    elements,
    lightFrom: Math.round(num(c.lightFrom, -1, elements.length - 1, -1)),
    fov: num(c.fov, 15, 100, 45),
    ...(l ? { light: { azimuth: num(l.azimuth, -180, 180, 60), elevation: num(l.elevation, -80, 80, 15), ...(HEX_COLOR.test(String(l.color)) ? { color: String(l.color) } : {}) } } : {}),
  };
}

/**
 * Compose une vue : l'IA choisit les objets (bibliothèque, existants ou à créer) et leur
 * placement ; les objets de la bibliothèque sont chargés ici, ceux à créer sont laissés au client.
 */
export async function composeView(
  request: ComposeRequest,
  catalog: Catalog,
  load: (type: string, id: string) => Promise<{ name: string; params: Record<string, unknown>; updatedAt: string } | null>,
): Promise<ComposeResponse> {
  const req: ComposeRequest = { ...request, current: trustedCurrent(request.current) };
  const raw = (await llmChat(req.provider, req.model, SYSTEM, userMessage(req, catalog), SCHEMA, req.current ? 0.3 : 0.7)) as Record<string, any>;
  const known = (type: string, id: string) => catalog[type]?.some((i) => i.id === id);

  const resolve = async (type: string, s: Record<string, unknown>, keepIndex: number | boolean) => {
    const id = str(s.libraryId);
    if (id && known(type, id)) {
      const item = await load(type, id);
      if (item) return { library: { id, name: item.name, params: item.params, updatedAt: item.updatedAt } };
    }
    if (keepIndex !== -1 && keepIndex !== false) return { keep: true };
    return { description: str(s.description) || str(s.label) || type };
  };

  const currentElements = req.current?.elements ?? [];
  const rawElements: unknown[] = Array.isArray(raw.elements) ? raw.elements.slice(0, VIEW_LIMITS.elements) : [];
  const proposed = rawElements
    // Index d'origine conservé : `lightFrom` désigne un élément de la liste brute du modèle.
    .map((e: any, rawIndex: number) => ({ e, rawIndex }))
    .filter(({ e }: any) => VIEW_ELEMENT_TYPES.includes(e?.type))
    .map(({ e, rawIndex }: any) => {
      let keep = Math.round(num(e.keep, -1, currentElements.length - 1, -1));
      let libraryId = known(e.type, str(e.libraryId)) ? str(e.libraryId) : '';
      const libName = catalog[e.type]?.find((i) => i.id === libraryId)?.name ?? '';
      let description = str(e.description);
      let fresh = false;
      // Objet de la bibliothèque déjà dans la vue : on reprend la copie de la vue (avec ses retouches),
      // pas l'original (une planète rendue rouge redevenait comme avant, signalé par Hugo).
      const copy = libraryId ? currentElements.findIndex((c) => c.type === e.type && c.sourceId === libraryId) : -1;
      if (copy >= 0) {
        keep = copy;
        libraryId = '';
      } else if (libraryId && !namesItem(req.prompt, libName)) {
        // Objet de la bibliothèque que la demande ne nomme pas : on crée celui qui est décrit.
        libraryId = '';
        description ||= [str(e.label), str(e.edit)].filter(Boolean).join('. ');
      }
      const kept = currentElements[keep];
      const renamed = !!kept && similarity(str(e.label), kept.name) < 0.5;
      const onlyOfType = rawElements.filter((x: any) => x?.type === e.type).length === 1;
      if (keep >= 0 && !libraryId && copy < 0 && kept && asksNew(req.prompt, e.type) && !namesItem(req.prompt, kept.name) && (!!str(e.edit) || renamed || onlyOfType)) {
        // « une planète rouge » sans nommer celle de la vue : l'élément « gardé » (retouché, rebaptisé, ou
        // seul de son type dans la réponse) est en fait l'objet décrit, à créer (sinon la planète A était
        // reprise telle quelle ou retouchée). Sans description du modèle, la demande elle-même la donne.
        keep = -1;
        fresh = true;
        description ||= [renamed ? str(e.label) : '', str(e.edit)].filter(Boolean).join('. ') || req.prompt;
      }
      // On ne reprend qu'un élément du même type (sinon ses paramètres seraient lus comme ceux d'un autre type).
      if (keep >= 0 && currentElements[keep]?.type !== e.type) keep = -1;
      return { ...e, rawIndex, label: str(e.label), libraryId, keep, description, fresh };
    });
  const matched = req.current ? preferCurrent(proposed, currentElements, catalog) : proposed;
  const keeps = req.current ? matchCurrent(matched, currentElements, req.prompt) : proposed.map(() => -1);

  const elements: ComposedElement[] = [];
  for (const [i, e] of matched.entries()) {
    const type = e.type;
    const keep = keeps[i];
    const r = await resolve(type, e, keep);
    elements.push({
      type,
      // Libellé vide : le client met le nom du type dans la langue de l'interface (aussi à la place
      // des libellés techniques que donnent parfois les modèles, « planet-1 »).
      label: /^[a-z]+[-_ ]?\d*$/i.test(str(e.label)) && VIEW_ELEMENT_TYPES.some((t) => str(e.label).toLowerCase().startsWith(t)) ? '' : str(e.label).slice(0, 80),
      x: num(e.x, -VIEW_LIMITS.x, VIEW_LIMITS.x, 0),
      y: num(e.y, -VIEW_LIMITS.y, VIEW_LIMITS.y, 0),
      size: num(e.size, VIEW_LIMITS.sizeMin, VIEW_LIMITS.sizeMax, 0.3),
      keep: r.keep ? keep : -1,
      library: r.library ?? null,
      description: r.description ?? null,
      // Retouche : seulement pour un objet repris (de la vue ou de la bibliothèque).
      edit: r.description ? null : str(e.edit) || null,
    });
  }
  // « Derrière » : index de la liste brute du modèle, recalé sur les éléments retenus.
  enforceBehind(
    elements,
    matched.map((e: { behind?: unknown }) => proposed.findIndex((p: { rawIndex: number }) => p.rawIndex === Math.round(num(e.behind, -1, 99, -1)))),
  );
  const sky = raw.skybox ?? {};
  // Vue modifiée : le fond ne change que si la demande en parle (ou le retouche). Quand elle le décrit,
  // la description l'emporte sur un « keep » du modèle (il gardait l'ancien fond tout en décrivant le nouveau).
  const sameSky = !!req.current?.skyboxSourceId && str(sky.libraryId) === req.current.skyboxSourceId;
  // « sur un fond presque sans étoiles… » : un nouveau fond, pas une retouche de l'ancien (qui gardait
  // ses galaxies et sa grosse tache lumineuse, signalé par Hugo). La retouche proposée sert de description.
  if (!sameSky && asksNew(req.prompt, 'skybox') && (str(sky.description) || str(sky.edit))) {
    sky.description = str(sky.description) || str(sky.edit);
    sky.edit = '';
    sky.keep = false;
  }
  // Un fond de la bibliothèque n'est pris que si la demande le nomme.
  const skyLib = catalog.skybox?.find((i) => i.id === str(sky.libraryId));
  if (skyLib && !namesItem(req.prompt, skyLib.name)) sky.libraryId = '';
  const describesSky = !!str(sky.description) || (!!str(sky.libraryId) && known('skybox', str(sky.libraryId)));
  const keepSky = !!req.current && (sameSky || !!str(sky.edit) || !SKY_WORDS.test(req.prompt) || !describesSky);
  const skyRes = keepSky ? { keep: true } : await resolve('skybox', sky, false);
  return {
    // Nom vide : le client garde le nom actuel (texte traduit côté interface).
    name: str(raw.name).slice(0, 80),
    skybox: { keep: !!skyRes.keep, library: skyRes.library ?? null, description: skyRes.description ?? null, edit: skyRes.description ? null : str(sky.edit) || null },
    elements,
    lightFrom: proposed.findIndex((p: { rawIndex: number }) => p.rawIndex === Math.round(num(raw.lightFrom, -1, 99, -1))),
    // Vue modifiée : la caméra ne change que si la demande en parle.
    camera: { fov: req.current && !CAMERA_WORDS.test(req.prompt) ? req.current.fov : num(raw.camera?.fov, 15, 100, 45) },
    light: req.current?.light && !LIGHT_WORDS.test(req.prompt) ? { color: '#ffffff', ...req.current.light } : {
      azimuth: defaultLightSide(
        req.prompt,
        num(raw.light?.azimuth, -180, 180, 60),
        [...elements].filter((e) => e.type === 'planet').sort((a, b) => b.size - a.size)[0],
      ),
      elevation: num(raw.light?.elevation, -80, 80, 15),
      // Couleur proposée par le modèle, sinon celle de la vue actuelle.
      color: HEX_COLOR.test(String(raw.light?.color)) ? String(raw.light.color) : (req.current?.light?.color ?? '#ffffff'),
    },
  };
}
