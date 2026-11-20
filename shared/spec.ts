// Description des paramètres d'un type d'objet. Une seule source sert à :
// - construire les contrôles du mode manuel,
// - imposer le format de sortie à l'IA (JSON Schema),
// - valider et compléter les fiches (enregistrées ou produites par l'IA).

/**
 * `note` : clé de traduction d'une remarque affichée sous le contrôle.
 * `help` : clé de traduction d'une aide derrière un « ? » à côté du libellé (au survol, ou affichée
 *   sous le contrôle d'un clic, pour les écrans tactiles).
 * `readout` : valeur lisible affichée sous le libellé, mise à jour au glissement (`solarMassLog10` :
 *   « 4 × 10⁶ sol » pour un curseur en puissance de dix).
 * `visibleIf` : contrôle affiché seulement si la condition est vraie (la valeur reste dans la fiche).
 * `random` : plage du dé pour un nombre, plus étroite que celle du curseur (réglages qui éclaircissent l'image :
 *   tirés ensemble dans toute leur plage, ils la saturaient de blanc). Curseurs et IA gardent `min` / `max`.
 * `paint` : couche que le pinceau peut retoucher sur l'objet (`shared/paint.ts`) ; icône pinceau à côté du curseur.
 * `initial` : couleur d'un objet neuf (`defaults`), quand elle diffère de `default`, valeur de repli de la
 *   validation et base du dé (teinte dorée de l'étoile neuve, blanc = couleur physique pour le reste).
 */
export type Field = { note?: string; help?: string; readout?: 'solarMassLog10'; visibleIf?: (p: Params) => boolean; paint?: string } & (
  | { type: 'number'; key: string; label: string; doc: string; min: number; max: number; step?: number; default: number; random?: [number, number] }
  | { type: 'int'; key: string; label: string; doc: string; min: number; max: number; default: number }
  | { type: 'color'; key: string; label: string; doc: string; default: string; initial?: string }
  | { type: 'bool'; key: string; label: string; doc: string; default: boolean }
  | { type: 'enum'; key: string; label: string; doc: string; options: { value: string; label: string }[]; default: string }
);

export interface Group {
  key: string;
  label: string;
  fields: Field[];
  /** Groupe affiché seulement si la condition est vraie (le groupe reste dans la fiche). */
  visibleIf?: (p: Params) => boolean;
  /** Autre libellé quand la condition est vraie (traduit par le chemin `type.groupe.key`). */
  altLabel?: { when: (p: Params) => boolean; key: string; label: string };
  /** Grande catégorie où le groupe est affiché (clé de `ObjectSpec.categories`) ; affichage seulement. */
  category?: string;
}

/**
 * Grande catégorie du panneau de réglages (ex. « Surface » : relief, océans, glace…), affichage seulement :
 * la fiche n'en garde aucune trace. Libellé traduit par le chemin `type.category.key`. `extra` : la section
 * hors curseurs (lunes, compagnons) y est rangée.
 */
export interface Category {
  key: string;
  label: string;
  extra?: boolean;
}

export interface ObjectSpec {
  type: string;
  label: string;
  version: number;
  /** Paramètres de premier niveau (hors groupes). */
  root: Field[];
  groups: Group[];
  /** Grandes catégories, dans l'ordre d'affichage (sans elles, les groupes se suivent simplement). */
  categories?: Category[];
  /**
   * Donnée structurée hors curseurs (ex. la composition d'une vue) : rangée sous `key`,
   * validée par `sanitize`, ignorée par les contrôles et le schéma générique.
   */
  extra?: {
    key: string;
    default: () => unknown;
    sanitize: (v: unknown, src: Record<string, unknown>) => unknown;
    /** Tirage aléatoire (bouton dé) d'après la fiche déjà tirée et son nom ; sans lui, la valeur par défaut. */
    random?: (p: Params, rand: () => number, name: string) => unknown;
  };
  /**
   * Données structurées cachées (retouches peintes d'une planète) : rangées sous `key`, validées par
   * `sanitize`, jamais montrées à l'IA (un prompt les garde telles quelles), remises à zéro par le dé.
   */
  data?: { key: string; default: () => unknown; sanitize: (v: unknown) => unknown }[];
  /** Conversion d'une fiche d'une version antérieure (avant validation). */
  migrate?: (input: Record<string, unknown>) => Record<string, unknown>;
  /** Contraintes entre champs à faire respecter après un tirage aléatoire. */
  constrain?: (p: Params, rand: () => number) => void;
}

export type Value = number | string | boolean;
export type Params = Record<string, Value | Record<string, Value>>;

const HEX = /^#[0-9a-fA-F]{6}$/;

export function defaults(spec: ObjectSpec): Params {
  const p: Params = {};
  const start = (f: Field): Value => (f.type === 'color' && f.initial ? f.initial : f.default);
  for (const f of spec.root) p[f.key] = start(f);
  for (const g of spec.groups) p[g.key] = Object.fromEntries(g.fields.map((f) => [f.key, start(f)]));
  if (spec.extra) p[spec.extra.key] = spec.extra.default() as Value;
  for (const d of spec.data ?? []) p[d.key] = d.default() as Value;
  return p;
}

function coerce(f: Field, v: unknown): Value {
  switch (f.type) {
    case 'number':
    case 'int': {
      let n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
      if (!Number.isFinite(n)) return f.default;
      n = Math.min(f.max, Math.max(f.min, n));
      return f.type === 'int' ? Math.round(n) : n;
    }
    case 'color': {
      if (typeof v !== 'string') return f.default;
      const s = v.trim();
      if (HEX.test(s)) return s.toLowerCase();
      if (/^#[0-9a-fA-F]{3}$/.test(s)) return ('#' + [...s.slice(1)].map((c) => c + c).join('')).toLowerCase();
      return f.default;
    }
    case 'bool':
      return typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : f.default;
    case 'enum':
      return typeof v === 'string' && f.options.some((o) => o.value === v) ? v : f.default;
  }
}

/** Complète les valeurs manquantes, borne les nombres, rejette les valeurs invalides. */
export function sanitize(spec: ObjectSpec, input: unknown): Params {
  let src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (spec.migrate) src = spec.migrate(src);
  const p: Params = {};
  for (const f of spec.root) p[f.key] = coerce(f, src[f.key]);
  for (const g of spec.groups) {
    const gs = (src[g.key] && typeof src[g.key] === 'object' ? src[g.key] : {}) as Record<string, unknown>;
    p[g.key] = Object.fromEntries(g.fields.map((f) => [f.key, coerce(f, gs[f.key])]));
  }
  if (spec.extra) p[spec.extra.key] = spec.extra.sanitize(src[spec.extra.key], src) as Value;
  for (const d of spec.data ?? []) p[d.key] = d.sanitize(src[d.key]) as Value;
  return p;
}

function fieldSchema(f: Field): Record<string, unknown> {
  const description = f.doc;
  switch (f.type) {
    case 'number':
      return { type: 'number', minimum: f.min, maximum: f.max, description };
    case 'int':
      return { type: 'integer', minimum: f.min, maximum: f.max, description };
    case 'color':
      return { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: description + ' (hex #rrggbb)' };
    case 'bool':
      return { type: 'boolean', description };
    case 'enum':
      return { type: 'string', enum: f.options.map((o) => o.value), description };
  }
}

export function jsonSchema(spec: ObjectSpec): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const f of spec.root) properties[f.key] = fieldSchema(f);
  for (const g of spec.groups) {
    properties[g.key] = {
      type: 'object',
      description: g.label,
      properties: Object.fromEntries(g.fields.map((f) => [f.key, fieldSchema(f)])),
      required: g.fields.map((f) => f.key),
      additionalProperties: false,
    };
  }
  return {
    type: 'object',
    properties,
    required: [...spec.root.map((f) => f.key), ...spec.groups.map((g) => g.key)],
    additionalProperties: false,
  };
}

export function group<T extends Record<string, Value>>(p: Params, key: string): T {
  return p[key] as T;
}
