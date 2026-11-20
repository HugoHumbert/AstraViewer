import * as THREE from 'three';
import { PAINT_LAYERS, PaintRaster, encodePoints, hasPaint, paintSignature, type LatLon, type Paint, type PaintLayer, type Stroke } from '../../../shared/paint.ts';

/** Largeur de la carte des retouches (≈ 20 km par texel à l'échelle de la Terre). */
const WIDTH = 2048;
const HEIGHT = WIDTH / 2;
/** Canal de chaque couche dans la texture (R villes, G forêts, B glace ; A libre, pour le relief plus tard). */
const CHANNEL: Record<PaintLayer, number> = { cities: 0, forests: 1, ice: 2 };

/** Coup en cours (pinceau tenu) : valeurs d'avant, points déjà tracés. */
interface Live {
  layer: PaintLayer;
  erase: boolean;
  size: number;
  strength: number;
  before: Float32Array;
  points: LatLon[];
}

/**
 * Retouches peintes d'une planète, sous forme de texture lue par le précalcul (`surface.frag`) : une carte
 * équirectangulaire par couche (`PaintRaster`, valeurs de -1 à 1), rangée dans un canal (0,5 = rien). Allouée
 * seulement pour une planète retouchée ; refaite seulement si le contenu change (`paintSignature`). Le coup
 * en cours se peint morceau par morceau, sans tout recalculer.
 */
export class PaintMask {
  private rasters = new Map<PaintLayer, PaintRaster>();
  private data: Uint8Array | null = null;
  private tex: THREE.DataTexture | null = null;
  /** Texture neutre d'un texel (planète sans retouche). */
  private readonly empty: THREE.DataTexture;
  private signature = '';
  private shown = new Set<PaintLayer>();
  private live: Live | null = null;
  /** Part peinte et gommée de chaque couche (calculée à la demande). */
  private covers = new Map<PaintLayer, { added: number; erased: number }>();

  constructor() {
    this.empty = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
    this.empty.needsUpdate = true;
  }

  /** Texture à lire, et s'il y a des retouches visibles. */
  get texture(): THREE.Texture {
    return this.shown.size && this.tex ? this.tex : this.empty;
  }
  get painted(): boolean {
    return this.shown.size > 0 || !!this.live;
  }
  /** Retouches visibles d'une couche (pour allouer la carte des villes, par exemple). */
  shows(layer: PaintLayer): boolean {
    return this.shown.has(layer) || this.live?.layer === layer;
  }
  /** Empreinte de la retouche affichée (clé de précalcul). */
  get key(): string {
    return this.signature;
  }

  private raster(layer: PaintLayer) {
    let r = this.rasters.get(layer);
    if (!r) this.rasters.set(layer, (r = new PaintRaster(WIDTH, HEIGHT)));
    return r;
  }

  private ensureTexture() {
    if (this.tex) return;
    this.data = new Uint8Array(WIDTH * HEIGHT * 4).fill(128);
    this.tex = new THREE.DataTexture(this.data, WIDTH, HEIGHT, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.wrapS = THREE.RepeatWrapping;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
  }

  /** Recopie des lignes d'une couche dans son canal (valeur 0 à 255, 128 = rien). */
  private write(layer: PaintLayer, rows: [number, number], visible = true) {
    this.ensureTexture();
    const values = this.rasters.get(layer)?.values;
    const c = CHANNEL[layer];
    for (let j = Math.max(0, rows[0]); j <= Math.min(HEIGHT - 1, rows[1]); j++) {
      for (let i = 0; i < WIDTH; i++) {
        const k = j * WIDTH + i;
        this.data![k * 4 + c] = visible && values ? Math.round((Math.max(-1, Math.min(1, values[k])) + 1) * 127.5) : 128;
      }
    }
    this.tex!.needsUpdate = true;
  }

  /** Met la carte à jour pour cette retouche ; renvoie vrai si elle a changé. */
  sync(paint: Paint | undefined): boolean {
    if (this.live) return false;
    const signature = paintSignature(paint);
    if (signature === this.signature) return false;
    this.signature = signature;
    this.covers.clear();
    const before = this.shown;
    this.shown = new Set();
    for (const layer of PAINT_LAYERS) {
      const on = !!paint && hasPaint(paint, layer) && !paint.hidden.includes(layer);
      if (on) {
        this.raster(layer).build(paint!, layer);
        this.shown.add(layer);
        this.write(layer, [0, HEIGHT - 1]);
      } else if (before.has(layer)) this.write(layer, [0, HEIGHT - 1], false);
    }
    // Plus aucune retouche : la mémoire est rendue.
    if (!signature) this.release();
    return true;
  }

  /** Part de la sphère peinte et gommée d'une couche (d'après la dernière retouche synchronisée). */
  coverage(paint: Paint | undefined, layer: PaintLayer): { added: number; erased: number } {
    this.sync(paint);
    let c = this.covers.get(layer);
    if (!c) {
      // Couche masquée : on la calcule quand même (la part reste affichée à côté de l'œil barré).
      const r = this.rasters.get(layer) ?? this.raster(layer);
      if (!this.shown.has(layer) && paint && hasPaint(paint, layer)) r.build(paint, layer);
      c = hasPaint(paint, layer) ? r.coverage() : { added: 0, erased: 0 };
      this.covers.set(layer, c);
    }
    return c;
  }

  /** Commence un coup de pinceau (ou de gomme) sur une couche. */
  begin(layer: PaintLayer, erase: boolean, size: number, strength = 1) {
    const r = this.raster(layer);
    // Couche masquée jusqu'ici : ses retouches réapparaissent (peindre les rend visibles).
    if (!this.shown.has(layer)) {
      this.shown.add(layer);
      this.write(layer, [0, HEIGHT - 1]);
    }
    this.live = { layer, erase, size, strength, before: r.values.slice(), points: [] };
  }

  /** Prolonge le coup en cours jusqu'à ce point. */
  extend(p: LatLon) {
    const live = this.live;
    if (!live) return;
    const last = live.points[live.points.length - 1];
    live.points.push(p);
    const rows = this.raster(live.layer).applyStroke(live, last ? [last, p] : [p], live.before);
    if (rows[1] >= rows[0]) this.write(live.layer, rows);
  }

  /** Fin du coup : le coup tel qu'il sera rangé dans la fiche (null s'il n'a rien tracé). */
  end(): Stroke | null {
    const live = this.live;
    this.live = null;
    if (!live || !live.points.length) return null;
    this.covers.delete(live.layer);
    // Points tels qu'ils seront relus (arrondis au centième de degré) : la carte ne sera pas refaite.
    const points = encodePoints(live.points);
    return { layer: live.layer, erase: live.erase, size: live.size, strength: live.strength, points };
  }

  /** Abandonne le coup en cours (deuxième doigt posé) : la couche revient à son état d'avant. */
  cancel() {
    const live = this.live;
    this.live = null;
    if (!live) return;
    this.raster(live.layer).values.set(live.before);
    this.write(live.layer, [0, HEIGHT - 1], this.shown.has(live.layer));
  }

  /** La fiche porte maintenant ce coup (ou la retouche regroupée) : la carte actuelle lui correspond déjà. */
  adopt(paint: Paint) {
    this.signature = paintSignature(paint);
    this.covers.clear();
  }

  private release() {
    this.tex?.dispose();
    this.tex = null;
    this.data = null;
    this.rasters.clear();
    this.shown.clear();
  }

  dispose() {
    this.release();
    this.empty.dispose();
  }
}

