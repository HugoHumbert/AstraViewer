import type { Field, ObjectSpec, Params, Value } from './spec.ts';

/**
 * Tirage aléatoire « plausible » d'une fiche, pour le bouton dé :
 * - les nombres s'écartent des valeurs par défaut sans aller systématiquement aux extrêmes ;
 * - ce qui est à zéro par défaut (lave, cratères, villes, tempêtes…) apparaît 4 fois sur 10 ;
 * - les couleurs d'un même groupe tournent ensemble sur le cercle des teintes : palettes harmonieuses ;
 * - la graine est toujours nouvelle ;
 * - la donnée hors curseurs aussi (lunes d'une planète, compagnons d'une étoile : `extra.random`), sauf
 *   pour une lune ou un compagnon (`child`) : pas de lunes de lunes ni de compagnons de compagnons.
 * `name` : nom de l'objet, d'où viennent ceux des lunes et des compagnons.
 */
export function randomize(spec: ObjectSpec, rand: () => number = Math.random, options: { name?: string; child?: boolean } = {}): Params {
  const p: Params = {};
  const field = (f: Field, hueShift: number): Value => {
    switch (f.type) {
      case 'int':
      case 'number': {
        if (f.key === 'seed') return Math.floor(rand() * (f.max + 1));
        // Option « absente » par défaut : présente 4 fois sur 10.
        if (f.default === f.min && rand() < 0.6) return f.default;
        const [lo, hi] = f.type === 'number' && f.random ? f.random : [f.min, f.max];
        const u = lo + rand() * (hi - lo);
        const v = f.default + (u - f.default) * 0.7;
        return f.type === 'int' ? Math.round(v) : +v.toFixed(3);
      }
      case 'color':
        return shiftHue(f.default, hueShift, rand);
      case 'bool':
        return rand() < 0.75 ? f.default : !f.default;
      case 'enum':
        return f.options[Math.floor(rand() * f.options.length)].value;
    }
  };
  const groupShift = () => (rand() < 0.6 ? (rand() - 0.5) * 0.15 : rand());
  const rootShift = groupShift();
  for (const f of spec.root) p[f.key] = field(f, rootShift);
  for (const g of spec.groups) {
    const shift = groupShift();
    p[g.key] = Object.fromEntries(g.fields.map((f) => [f.key, field(f, shift)]));
  }
  if (spec.extra) p[spec.extra.key] = spec.extra.default() as Value;
  for (const d of spec.data ?? []) p[d.key] = d.default() as Value;
  spec.constrain?.(p, rand);
  // Après les contraintes : les lunes se placent d'après les anneaux et le rayon définitifs.
  if (spec.extra?.random && !options.child) p[spec.extra.key] = spec.extra.random(p, rand, options.name ?? '') as Value;
  return p;
}

/** Fait tourner la teinte d'une couleur (#rrggbb) de `shift` tour, avec un léger écart de saturation. */
export function shiftHue(hex: string, shift: number, rand: () => number): string {
  const n = parseInt(hex.slice(1), 16);
  let [h, s, l] = rgbToHsl((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  h = (h + shift + 1) % 1;
  s = Math.min(1, Math.max(0, s * (0.8 + rand() * 0.4)));
  const [r, g, b] = hslToRgb(h, s, l);
  return '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
