import { VIEW_ELEMENT_TYPES, VIEW_LIMITS } from '../shared/view.ts';
import type { ComposeRequest, ComposeResponse, ComposedElement } from '../shared/registry.ts';
import { historyText, llmChat } from './llm.ts';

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
- libraryId: an existing object from the user's library (exact id from the catalog) when the user names it or when it clearly fits;
- keep: index of an element of the current shot to keep as is (for modifications), else -1;
- description: otherwise, a precise English description of the object to create (colors, mood, features), for a separate generator.
Leave unused sources empty ("" or -1).
To change how an element LOOKS (for example "add rings to A", "make the moon redder", "more clouds"), reuse it (keep or libraryId) and write the change in "edit" as a short English instruction for the object generator. Use "edit" only for elements the request wants changed; otherwise "edit" = "". Moving or resizing on screen is not an edit (change x, y, size).
Composition: follow the user's placement words literally (left, right, top, "a large part of the screen"...). Otherwise use the rule of thirds, leave breathing room, avoid overlapping centers, put bigger objects in front.
Light: by default lightFrom = -1 and the light comes from light.azimuth (0 = from the camera, front-lit; 90 = from the right; -90 = from the left; 180 = backlit, only a rim of light) and light.elevation. Three-quarter light (azimuth 40-70 or -40 to -70) shows the objects best; light the main object from the side of the frame center (main object on the right of the frame: negative azimuth, from the left; on the left: positive azimuth), so its lit face is visible. Set lightFrom to a star's index only when the user asks for that star to light the scene.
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
        },
        required: ['type', 'label', 'libraryId', 'keep', 'description', 'edit', 'x', 'y', 'size'],
      },
    },
    lightFrom: { type: 'integer', minimum: -1, maximum: VIEW_LIMITS.elements - 1 },
    camera: { type: 'object', properties: { fov: { type: 'number', minimum: 15, maximum: 100 } }, required: ['fov'] },
    light: {
      type: 'object',
      properties: { azimuth: { type: 'number', minimum: -180, maximum: 180 }, elevation: { type: 'number', minimum: -80, maximum: 80 } },
      required: ['azimuth', 'elevation'],
    },
  },
  required: ['name', 'skybox', 'elements', 'lightFrom', 'camera', 'light'],
};

/**
 * Mots entiers, accents compris (la frontière \b de JavaScript ignore les lettres accentuées :
 * « éclaire » n'était pas reconnu).
 */
function wordsRegex(words: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}])(${words.join('|')})(?![\\p{L}])`, 'iu');
}

/** Mots qui désignent le fond dans une demande (on ne recrée la skybox d'une vue que s'ils apparaissent). */
const SKY_WORDS = wordsRegex(['fond', 'ciel', 'skybox', 'n[ée]buleuse\\p{L}*', 'voie lact[ée]e', 'background', 'sky', 'nebula\\p{L}*', 'milky way', 'backdrop']);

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
  proposed: { type: string; label: string; keep: number; libraryId: string }[],
  current: { type: string; name: string }[],
  prompt = '',
): number[] {
  const replacing = REPLACE_WORDS.test(prompt);
  const used = new Set(proposed.map((p) => p.keep).filter((k) => k >= 0));
  return proposed.map((p) => {
    if (p.keep >= 0 || p.libraryId) return p.keep;
    let best = -1;
    let score = 0.5;
    current.forEach((c, i) => {
      if (used.has(i) || c.type !== p.type) return;
      const s = similarity(p.label, c.name);
      if (s >= score) { best = i; score = s; }
    });
    // Un seul élément de ce type de part et d'autre : c'est forcément lui (sauf demande de remplacement).
    if (best < 0 && !replacing) {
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
 * Compose une vue : l'IA choisit les objets (bibliothèque, existants ou à créer) et leur
 * placement ; les objets de la bibliothèque sont chargés ici, ceux à créer sont laissés au client.
 */
export async function composeView(
  req: ComposeRequest,
  catalog: Catalog,
  load: (type: string, id: string) => Promise<{ name: string; params: Record<string, unknown>; updatedAt: string } | null>,
): Promise<ComposeResponse> {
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
  const proposed = (Array.isArray(raw.elements) ? raw.elements.slice(0, VIEW_LIMITS.elements) : [])
    // Index d'origine conservé : `lightFrom` désigne un élément de la liste brute du modèle.
    .map((e: any, rawIndex: number) => ({ e, rawIndex }))
    .filter(({ e }: any) => VIEW_ELEMENT_TYPES.includes(e?.type))
    .map(({ e, rawIndex }: any) => {
      let keep = Math.round(num(e.keep, -1, currentElements.length - 1, -1));
      // On ne reprend qu'un élément du même type (sinon ses paramètres seraient lus comme ceux d'un autre type).
      if (keep >= 0 && currentElements[keep]?.type !== e.type) keep = -1;
      return { ...e, rawIndex, label: str(e.label), libraryId: known(e.type, str(e.libraryId)) ? str(e.libraryId) : '', keep };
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
      // Libellé vide : le client met le nom du type dans la langue de l'interface.
      label: str(e.label).slice(0, 80),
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
  const sky = raw.skybox ?? {};
  // Vue modifiée : le fond ne change que si la demande en parle.
  const keepSky = !!req.current && (sky.keep === true || !SKY_WORDS.test(req.prompt) || !!str(sky.edit));
  const skyRes = keepSky && !known('skybox', str(sky.libraryId)) ? { keep: true } : await resolve('skybox', sky, false);
  return {
    // Nom vide : le client garde le nom actuel (texte traduit côté interface).
    name: str(raw.name).slice(0, 80),
    skybox: { keep: !!skyRes.keep, library: skyRes.library ?? null, description: skyRes.description ?? null, edit: skyRes.description ? null : str(sky.edit) || null },
    elements,
    lightFrom: proposed.findIndex((p: { rawIndex: number }) => p.rawIndex === Math.round(num(raw.lightFrom, -1, 99, -1))),
    // Vue modifiée : la caméra ne change que si la demande en parle.
    camera: { fov: req.current && !CAMERA_WORDS.test(req.prompt) ? req.current.fov : num(raw.camera?.fov, 15, 100, 45) },
    light: req.current?.light && !LIGHT_WORDS.test(req.prompt) ? req.current.light : {
      azimuth: defaultLightSide(
        req.prompt,
        num(raw.light?.azimuth, -180, 180, 60),
        [...elements].filter((e) => e.type === 'planet').sort((a, b) => b.size - a.size)[0],
      ),
      elevation: num(raw.light?.elevation, -80, 80, 15),
    },
  };
}
