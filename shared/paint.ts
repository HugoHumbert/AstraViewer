/**
 * Retouches peintes sur une planète (pinceau et gomme) : logique pure, partagée par le client (rendu,
 * interface) et le serveur (validation).
 *
 * Une couche peinte s'ajoute **par-dessus** son curseur : le pinceau force la présence (villes, forêts,
 * glace), la gomme force l'absence ; le curseur garde son rôle (la part laissée au hasard) et ne bouge pas.
 *
 * Stockage dans la fiche (`params.paint`) : la liste des coups de pinceau, compacte (points en degrés au
 * centième, 4 octets par point, en base64), plus une image de base par couche quand les plus anciens coups
 * ont été regroupés (au-delà du plafond). Indépendante de la résolution : un export 8K reste net.
 *
 * Valeur d'une couche en un point : `m` entre -1 (gommé) et 1 (peint), 0 = rien de peint. Un coup la
 * mène vers 1 (pinceau) ou -1 (gomme) selon sa couverture : le dernier coup l'emporte.
 */

export const PAINT_LAYERS = ['cities', 'forests', 'ice'] as const;
export type PaintLayer = (typeof PAINT_LAYERS)[number];

export interface Stroke {
  layer: PaintLayer;
  /** Gomme : mène vers -1 (absence forcée) au lieu de 1. */
  erase: boolean;
  /** Rayon du pinceau, en radians sur la sphère. */
  size: number;
  /** Force (0 à 1) : part du chemin parcouru vers la cible là où le pinceau couvre entièrement. */
  strength: number;
  /** Points du tracé, encodés (`encodePoints`). */
  points: string;
}

export interface Paint {
  strokes: Stroke[];
  /** Image de base par couche (anciens coups regroupés), encodée (`encodeBase`). */
  base: Partial<Record<PaintLayer, string>>;
  /** Couches dont les retouches sont masquées (rendu natif, sans rien effacer). */
  hidden: PaintLayer[];
}

/** Point du tracé : latitude et longitude en radians (longitude au sens de `dirFromUv`). */
export interface LatLon {
  lat: number;
  lon: number;
}

export const MIN_BRUSH = 0.004;
export const MAX_BRUSH = 0.6;
/** Plafonds (fiche de quelques centaines de Ko au plus, même avec des lunes peintes). */
export const MAX_POINTS = 30000;
export const MAX_STROKES = 3000;
export const MAX_STROKE_POINTS = 4000;
/** Taille de l'image de base (anciens coups regroupés) : ≈ 40 km par pixel à l'échelle de la Terre. */
export const BASE_W = 1024;
export const BASE_H = 512;
const MAX_BASE_CHARS = 800_000;

export const emptyPaint = (): Paint => ({ strokes: [], base: {}, hidden: [] });

// ---------------------------------------------------------------- encodage

const QUANT = 100; // centièmes de degré (≈ 1 km sur la Terre)
const DEG = 180 / Math.PI;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: string): Uint8Array | null {
  if (typeof text !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  try {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Points du tracé → texte compact (deux entiers de 16 bits par point). */
export function encodePoints(points: LatLon[]): string {
  const view = new DataView(new ArrayBuffer(points.length * 4));
  points.forEach((p, i) => {
    const lat = Math.round(Math.max(-90, Math.min(90, p.lat * DEG)) * QUANT);
    let lon = ((p.lon * DEG) % 360 + 540) % 360 - 180; // -180 à 180
    lon = Math.round(lon * QUANT);
    if (lon > 18000) lon -= 36000;
    view.setInt16(i * 4, lat, true);
    view.setInt16(i * 4 + 2, Math.max(-18000, Math.min(18000, lon)), true);
  });
  return toBase64(new Uint8Array(view.buffer));
}

export function decodePoints(text: string): LatLon[] {
  const bytes = fromBase64(text);
  if (!bytes || bytes.length % 4) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: LatLon[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    const lat = Math.max(-9000, Math.min(9000, view.getInt16(i, true)));
    const lon = Math.max(-18000, Math.min(18000, view.getInt16(i + 2, true)));
    out.push({ lat: lat / QUANT / DEG, lon: lon / QUANT / DEG });
  }
  return out;
}

const pointCount = (text: string) => Math.floor((text.length * 3) / 4 / 4);

/** Nombre total de points des coups (pour le plafond). */
export function paintPoints(paint: Paint): number {
  return paint.strokes.reduce((n, s) => n + pointCount(s.points), 0);
}

/**
 * Image de base → texte compact : valeur quantifiée sur un octet (0 = gommé, 128 ≈ rien, 255 = peint), par
 * plages de même valeur (octet, puis longueur en entier variable). Une retouche est surtout vide : quelques Ko.
 */
export function encodeBase(values: Float32Array): string {
  const bytes: number[] = [];
  const q = (v: number) => Math.round((Math.max(-1, Math.min(1, v)) + 1) * 127.5);
  let i = 0;
  while (i < values.length) {
    const v = q(values[i]);
    let run = 1;
    while (i + run < values.length && q(values[i + run]) === v) run++;
    bytes.push(v);
    for (let r = run; ; ) {
      if (r < 0x80) {
        bytes.push(r);
        break;
      }
      bytes.push((r & 0x7f) | 0x80);
      r >>>= 7;
    }
    i += run;
  }
  return toBase64(Uint8Array.from(bytes));
}

/** Texte → image de base (BASE_W × BASE_H) ; null si le texte est invalide (taille, plages). */
export function decodeBase(text: string): Float32Array | null {
  if (typeof text !== 'string' || text.length > MAX_BASE_CHARS) return null;
  const bytes = fromBase64(text);
  if (!bytes) return null;
  const out = new Float32Array(BASE_W * BASE_H);
  let at = 0;
  let i = 0;
  while (i < bytes.length) {
    const v = bytes[i++] / 127.5 - 1;
    let run = 0;
    let shift = 0;
    for (;;) {
      if (i >= bytes.length || shift > 28) return null;
      const b = bytes[i++];
      run |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7;
    }
    if (run <= 0 || at + run > out.length) return null;
    out.fill(Math.abs(v) < 0.006 ? 0 : v, at, at + run);
    at += run;
  }
  return at === out.length ? out : null;
}

// ---------------------------------------------------------------- validation

const isLayer = (v: unknown): v is PaintLayer => typeof v === 'string' && (PAINT_LAYERS as readonly string[]).includes(v);
const clamp = (v: unknown, min: number, max: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);

/**
 * Valide une retouche (fiche enregistrée, importée, jointe à un prompt) : coups bornés, points
 * décodables, plafonds respectés (au-delà, les coups suivants sont ignorés), images de base décodables.
 */
export function sanitizePaint(input: unknown): Paint {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const strokes: Stroke[] = [];
  let points = 0;
  for (const raw of Array.isArray(src.strokes) ? src.strokes : []) {
    if (strokes.length >= MAX_STROKES) break;
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    if (!isLayer(s.layer) || typeof s.points !== 'string') continue;
    const bytes = fromBase64(s.points);
    if (!bytes || !bytes.length || bytes.length % 4 || bytes.length / 4 > MAX_STROKE_POINTS) continue;
    const n = bytes.length / 4;
    if (points + n > MAX_POINTS) break;
    points += n;
    strokes.push({
      layer: s.layer,
      erase: s.erase === true,
      size: clamp(s.size, MIN_BRUSH, MAX_BRUSH, 0.05),
      strength: clamp(s.strength, 0, 1, 1),
      points: s.points,
    });
  }
  const base: Paint['base'] = {};
  const rawBase = (src.base && typeof src.base === 'object' ? src.base : {}) as Record<string, unknown>;
  for (const layer of PAINT_LAYERS) {
    const text = rawBase[layer];
    if (typeof text === 'string' && decodeBase(text)) base[layer] = text;
  }
  const hidden = Array.isArray(src.hidden) ? PAINT_LAYERS.filter((l) => (src.hidden as unknown[]).includes(l)) : [];
  return { strokes, base, hidden };
}

/** La couche a des retouches (coups ou image de base). */
export function hasPaint(paint: Paint | undefined, layer?: PaintLayer): boolean {
  if (!paint) return false;
  if (!layer) return paint.strokes.length > 0 || Object.keys(paint.base).length > 0;
  return !!paint.base[layer] || paint.strokes.some((s) => s.layer === layer);
}

/** Retouches visibles d'une couche (présentes et pas masquées). */
export const paintShown = (paint: Paint | undefined, layer: PaintLayer) => hasPaint(paint, layer) && !paint!.hidden.includes(layer);

// ---------------------------------------------------------------- rendu (carte équirectangulaire)

/**
 * Carte d'une couche, `width` × `height` (ligne 0 = pôle sud, convention UV de `SphereGeometry` : u = longitude
 * de `dirFromUv`, v = 1 − colatitude / π). Valeurs entre -1 et 1.
 */
export class PaintRaster {
  readonly values: Float32Array;
  /** Couverture du coup en cours (réutilisée) et plages de colonnes touchées par ligne. */
  private cover: Float32Array;
  private spanMin: Int32Array;
  private spanMax: Int32Array;
  private rowCos: Float64Array;
  private rowSin: Float64Array;
  private colCos: Float64Array;
  private colSin: Float64Array;

  constructor(readonly width: number, readonly height: number) {
    this.values = new Float32Array(width * height);
    this.cover = new Float32Array(width * height);
    this.spanMin = new Int32Array(height).fill(width);
    this.spanMax = new Int32Array(height).fill(-1);
    this.rowCos = new Float64Array(height);
    this.rowSin = new Float64Array(height);
    this.colCos = new Float64Array(width);
    this.colSin = new Float64Array(width);
    for (let j = 0; j < height; j++) {
      const theta = (1 - (j + 0.5) / height) * Math.PI; // colatitude
      this.rowCos[j] = Math.cos(theta);
      this.rowSin[j] = Math.sin(theta);
    }
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width) * 2 * Math.PI;
      this.colCos[i] = Math.cos(lon);
      this.colSin[i] = Math.sin(lon);
    }
  }

  clear() {
    this.values.fill(0);
  }

  /** Part de la sphère peinte (valeur > 0,5) et gommée (< -0,5), pondérée par l'aire. */
  coverage(): { added: number; erased: number } {
    let added = 0;
    let erased = 0;
    let total = 0;
    for (let j = 0; j < this.height; j++) {
      const w = this.rowSin[j];
      total += w * this.width;
      const row = j * this.width;
      for (let i = 0; i < this.width; i++) {
        const v = this.values[row + i];
        if (v > 0.5) added += w;
        else if (v < -0.5) erased += w;
      }
    }
    return { added: added / total, erased: erased / total };
  }

  /** Recopie une image de base (BASE_W × BASE_H), rééchantillonnée (bilinéaire). */
  setBase(base: Float32Array) {
    const { width, height } = this;
    for (let j = 0; j < height; j++) {
      const y = Math.min(BASE_H - 1, Math.max(0, ((j + 0.5) / height) * BASE_H - 0.5));
      const y0 = Math.floor(y);
      const y1 = Math.min(BASE_H - 1, y0 + 1);
      const fy = y - y0;
      for (let i = 0; i < width; i++) {
        const x = ((i + 0.5) / width) * BASE_W - 0.5;
        const x0 = (Math.floor(x) + BASE_W) % BASE_W;
        const x1 = (x0 + 1) % BASE_W;
        const fx = x - Math.floor(x);
        const a = base[y0 * BASE_W + x0] * (1 - fx) + base[y0 * BASE_W + x1] * fx;
        const b = base[y1 * BASE_W + x0] * (1 - fx) + base[y1 * BASE_W + x1] * fx;
        this.values[j * width + i] = a * (1 - fy) + b * fy;
      }
    }
  }

  /** Ajoute la couverture d'une touche du pinceau (centre, rayon) au coup en cours. */
  private dab(lat: number, lon: number, r: number) {
    const { width, height } = this;
    const ct = Math.sin(lat); // cos(colatitude)
    const st = Math.cos(lat);
    const cr = Math.cos(r);
    const cl = Math.cos(lon);
    const sl = Math.sin(lon);
    // Lignes concernées : colatitude du centre ± rayon.
    const theta = Math.PI / 2 - lat;
    const j0 = Math.max(0, Math.floor((1 - (theta + r) / Math.PI) * height) - 1);
    const j1 = Math.min(height - 1, Math.ceil((1 - (theta - r) / Math.PI) * height) + 1);
    for (let j = j0; j <= j1; j++) {
      const cosT = this.rowCos[j];
      const sinT = this.rowSin[j];
      // Écart de longitude maximal sur cette ligne : cos d = cosθ·cosθc + sinθ·sinθc·cos Δλ ≥ cos r.
      const denom = sinT * st;
      let full = false;
      let span = 0;
      if (denom < 1e-9) {
        if (cosT * ct < cr) continue;
        full = true;
      } else {
        const c = (cr - cosT * ct) / denom;
        if (c >= 1) continue;
        if (c <= -1) full = true;
        else span = Math.acos(c);
      }
      const row = j * width;
      const visit = (i: number) => {
        // cos de la distance angulaire au centre.
        const cosD = cosT * ct + sinT * st * (this.colCos[i] * cl + this.colSin[i] * sl);
        if (cosD < cr) return;
        const d = Math.acos(Math.min(1, cosD)) / r;
        // Pinceau net au cœur, bord adouci sur le dernier tiers.
        const t = Math.min(1, Math.max(0, (d - 0.65) / 0.35));
        const w = 1 - t * t * (3 - 2 * t);
        if (w > this.cover[row + i]) this.cover[row + i] = w;
      };
      if (full) {
        for (let i = 0; i < width; i++) visit(i);
        this.spanMin[j] = 0;
        this.spanMax[j] = width - 1;
        continue;
      }
      // Colonnes de lon - span à lon + span (en passant éventuellement par 0).
      const u0 = Math.floor(((lon - span) / (2 * Math.PI)) * width) - 1;
      const u1 = Math.ceil(((lon + span) / (2 * Math.PI)) * width) + 1;
      if (u1 - u0 >= width) {
        for (let i = 0; i < width; i++) visit(i);
        this.spanMin[j] = 0;
        this.spanMax[j] = width - 1;
        continue;
      }
      for (let u = u0; u <= u1; u++) {
        const i = ((u % width) + width) % width;
        visit(i);
        if (i < this.spanMin[j]) this.spanMin[j] = i;
        if (i > this.spanMax[j]) this.spanMax[j] = i;
      }
    }
  }

  /** Touches le long d'un tracé (arc de grand cercle entre deux points, une touche par tiers de rayon). */
  private trace(points: LatLon[], r: number) {
    const dir = (p: LatLon) => [-Math.cos(p.lon) * Math.cos(p.lat), Math.sin(p.lat), Math.sin(p.lon) * Math.cos(p.lat)];
    const latLon = (v: number[]): LatLon => {
      const len = Math.hypot(v[0], v[1], v[2]) || 1;
      return { lat: Math.asin(Math.max(-1, Math.min(1, v[1] / len))), lon: Math.atan2(v[2], -v[0]) };
    };
    let prev: number[] | null = null;
    for (const p of points) {
      const d = dir(p);
      if (prev) {
        const ang = Math.acos(Math.max(-1, Math.min(1, prev[0] * d[0] + prev[1] * d[1] + prev[2] * d[2])));
        const steps = Math.min(400, Math.ceil(ang / (r * 0.33)));
        for (let k = 1; k < steps; k++) {
          const f = k / steps;
          const q = latLon([prev[0] + (d[0] - prev[0]) * f, prev[1] + (d[1] - prev[1]) * f, prev[2] + (d[2] - prev[2]) * f]);
          this.dab(q.lat, q.lon, r);
        }
      }
      this.dab(p.lat, p.lon, r);
      prev = d;
    }
  }

  /**
   * Applique un coup : sa couverture (max des touches) mène la valeur vers 1 ou -1. `before` : valeurs
   * d'avant le coup en cours, qu'on prolonge morceau par morceau (`points` = le dernier segment) : la
   * couverture déjà obtenue se retrouve d'après `before`, et le coup reste un seul coup (pas d'accumulation
   * là où deux segments se chevauchent). Renvoie les lignes touchées.
   */
  applyStroke(stroke: Pick<Stroke, 'erase' | 'size' | 'strength'>, points: LatLon[], before?: Float32Array): [number, number] {
    this.trace(points, stroke.size);
    const target = stroke.erase ? -1 : 1;
    let first = this.height;
    let last = -1;
    for (let j = 0; j < this.height; j++) {
      if (this.spanMax[j] < 0) continue;
      first = Math.min(first, j);
      last = j;
      const row = j * this.width;
      for (let i = this.spanMin[j]; i <= this.spanMax[j]; i++) {
        const c = this.cover[row + i];
        if (c <= 0) continue;
        const b = before ? before[row + i] : this.values[row + i];
        let cov = c * stroke.strength;
        if (before) {
          const span = target - b;
          cov = Math.max(cov, Math.abs(span) > 1e-6 ? (this.values[row + i] - b) / span : 1);
        }
        this.values[row + i] = b + (target - b) * cov;
        this.cover[row + i] = 0;
      }
      this.spanMin[j] = this.width;
      this.spanMax[j] = -1;
    }
    return [first, last];
  }

  /** Recalcule toute la couche : image de base, puis chaque coup dans l'ordre. */
  build(paint: Paint, layer: PaintLayer) {
    const base = paint.base[layer] ? decodeBase(paint.base[layer]!) : null;
    if (base) this.setBase(base);
    else this.clear();
    for (const s of paint.strokes) if (s.layer === layer) this.applyStroke(s, decodePoints(s.points));
  }
}

/**
 * Regroupe les plus anciens coups dans l'image de base de leur couche, jusqu'à repasser sous la moitié des
 * plafonds : la fiche ne grossit plus, et seuls ces anciens coups ne s'annulent plus un par un.
 * Renvoie la retouche inchangée si les plafonds ne sont pas atteints.
 */
export function consolidate(paint: Paint, force = false): Paint {
  const total = paintPoints(paint);
  if (!force && total <= MAX_POINTS * 0.9 && paint.strokes.length <= MAX_STROKES * 0.9) return paint;
  // Coups les plus anciens jusqu'à ne garder que la moitié des plafonds.
  let keepFrom = 0;
  let points = total;
  while (keepFrom < paint.strokes.length && (force || points > MAX_POINTS / 2 || paint.strokes.length - keepFrom > MAX_STROKES / 2)) {
    points -= pointCount(paint.strokes[keepFrom].points);
    keepFrom++;
  }
  const merged = paint.strokes.slice(0, keepFrom);
  const base = { ...paint.base };
  const raster = new PaintRaster(BASE_W, BASE_H);
  for (const layer of PAINT_LAYERS) {
    if (!merged.some((s) => s.layer === layer)) continue;
    raster.build({ strokes: merged, base: paint.base, hidden: [] }, layer);
    base[layer] = encodeBase(raster.values);
  }
  return { strokes: paint.strokes.slice(keepFrom), base, hidden: paint.hidden };
}

/** Empreinte du contenu (pour ne pas refaire une carte identique) : tout compte, l'ordre aussi. */
export function paintSignature(paint: Paint | undefined): string {
  if (!paint || !hasPaint(paint)) return '';
  let h = 0x811c9dc5;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ 0x7c, 0x01000193);
  };
  for (const s of paint.strokes) mix(`${s.layer}${s.erase ? 1 : 0}${s.size}${s.strength}${s.points}`);
  for (const layer of PAINT_LAYERS) mix(paint.base[layer] ?? '');
  mix(paint.hidden.join(','));
  return `${paint.strokes.length}:${(h >>> 0).toString(36)}`;
}

/** Retire toutes les retouches d'une couche. */
export function clearLayer(paint: Paint, layer: PaintLayer): Paint {
  const { [layer]: _gone, ...base } = paint.base;
  return { strokes: paint.strokes.filter((s) => s.layer !== layer), base, hidden: paint.hidden.filter((l) => l !== layer) };
}
