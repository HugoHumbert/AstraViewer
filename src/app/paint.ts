import * as THREE from 'three';
import { MAX_BRUSH, MIN_BRUSH, MAX_STROKE_POINTS, clearLayer, consolidate, paintPoints, type LatLon, type Paint, type PaintLayer } from '../../shared/paint.ts';
import type { PlanetParams } from '../../shared/planet.ts';
import type { Params } from '../../shared/spec.ts';
import type { PlanetEditor } from '../editors/planet.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { $, storage, toast } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import type { App } from './types.ts';

const SIZE_KEY = 'astra.paint.size';
/** Écart minimal entre deux points enregistrés, en part du rayon du pinceau (le tracé est complété entre eux). */
const SPACING = 0.25;

/** Angle entre deux points de la sphère. */
function angle(a: LatLon, b: LatLon) {
  const c = Math.sin(a.lat) * Math.sin(b.lat) + Math.cos(a.lat) * Math.cos(b.lat) * Math.cos(a.lon - b.lon);
  return Math.acos(Math.max(-1, Math.min(1, c)));
}

/**
 * Pinceau et gomme sur la planète (demande d'Hugo, 2026-11-20). Un mode, très visible (bordure, barre
 * flottante, cercle du pinceau), qu'on ouvre depuis l'icône pinceau d'un curseur et qu'on quitte par
 * « Terminé » ou Échap. Dans ce mode :
 * - clic gauche (ou un doigt) **sur la planète** : peindre ; clic droit : gommer ; clic molette, ou glissement
 *   parti d'à côté de la planète : la caméra tourne ; deux doigts tournent et zooment ;
 * - Ctrl + molette, ou [ et ] : taille du pinceau ; la molette seule zoome.
 * Chaque coup devient une étape d'annulation ; la fiche ne change qu'au relâchement (le rendu suit en direct).
 */
export class PaintTool {
  layer: PaintLayer | null = null;
  private erase = false;
  private size = Math.min(MAX_BRUSH, Math.max(MIN_BRUSH, Number(storage.get(SIZE_KEY)) || 0.06));
  /** Bouton du milieu et gestes tactiles de la caméra hors du mode (rétablis en sortant). */
  private middle: THREE.MOUSE | null = null;
  private touchGestures: { ONE?: THREE.TOUCH | null; TWO?: THREE.TOUCH | null } | null = null;
  private bar: HTMLElement;
  private stroke: { pointerId: number; last: LatLon; points: number } | null = null;
  private touches = new Set<number>();
  /** Le coup en cours gomme (outil Gomme, ou clic droit). */
  private strokeErase = false;
  /** Appelé quand le mode change (icônes des curseurs). */
  onChange: () => void = () => {};

  constructor(
    private app: App,
    private editor: PlanetEditor,
    private viewport = $('#viewport'),
  ) {
    this.bar = document.createElement('div');
    this.bar.id = 'paint-bar';
    this.bar.hidden = true;
    this.viewport.append(this.bar);
    // Écoute en capture sur le conteneur : avant la caméra (OrbitControls) et le clic sur une lune.
    this.viewport.addEventListener('pointerdown', (e) => this.down(e), { capture: true });
    this.viewport.addEventListener('pointermove', (e) => this.move(e), { capture: true });
    for (const ev of ['pointerup', 'pointercancel'] as const) this.viewport.addEventListener(ev, (e) => this.up(e), { capture: true });
    this.viewport.addEventListener('pointerleave', () => !this.stroke && this.editor.showBrush(null, 0, false));
    this.viewport.addEventListener('contextmenu', (e) => this.layer && e.preventDefault());
    this.viewport.addEventListener('wheel', (e) => this.wheel(e), { capture: true, passive: false });
    window.addEventListener('keydown', (e) => this.key(e));
  }

  get active() {
    return this.layer !== null;
  }

  /** La planète affichée se peint (tellurique, onglet Planètes) ; d'après la fiche, pas le rendu (en retard d'une image). */
  private get paintable() {
    return this.app.editor.type === 'planet' && (this.app.state().params as unknown as PlanetParams).kind === 'terrestrial';
  }

  /** Mode peinture sur une couche (ou changement de couche). */
  start(layer: PaintLayer) {
    if (!this.paintable) return;
    this.layer = layer;
    this.erase = false;
    this.viewport.classList.add('painting');
    this.editor.setPainting(true);
    // Clic molette : tourner la vue (le clic gauche peint, le droit gomme).
    const buttons = this.app.viewer.controls.mouseButtons;
    if (this.middle === null) this.middle = buttons.MIDDLE ?? THREE.MOUSE.DOLLY;
    buttons.MIDDLE = THREE.MOUSE.ROTATE;
    // Écran tactile : la caméra voit tous les doigts (sinon, le premier gardé par le pinceau, elle ne voyait que
    // le second et ne zoomait jamais) ; un doigt ne la fait pas tourner (il peint), deux doigts zooment et tournent.
    const controls = this.app.viewer.controls;
    if (!this.touchGestures) this.touchGestures = { ...controls.touches };
    controls.touches = { ONE: null as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.render();
    this.onChange();
  }

  stop() {
    if (!this.layer) return;
    if (this.stroke) this.cancelStroke();
    this.layer = null;
    this.viewport.classList.remove('painting');
    this.bar.hidden = true;
    if (this.middle !== null) this.app.viewer.controls.mouseButtons.MIDDLE = this.middle;
    this.middle = null;
    if (this.touchGestures) this.app.viewer.controls.touches = this.touchGestures as typeof this.app.viewer.controls.touches;
    this.touchGestures = null;
    this.editor.setPainting(false);
    this.onChange();
  }

  /** L'objet affiché a changé : le mode s'arrête s'il ne s'applique plus (géante gazeuse, autre onglet). */
  objectChanged() {
    if (this.layer && !this.paintable) this.stop();
  }

  private label(layer: PaintLayer) {
    return t(`paint.layer.${layer}` as MessageKey);
  }

  /** Barre flottante : couche, pinceau / gomme, taille, Terminé. */
  private render() {
    const layer = this.layer!;
    this.bar.replaceChildren();
    this.bar.hidden = false;
    const title = Object.assign(document.createElement('span'), { className: 'paint-title' });
    title.append(icon('brush'), document.createTextNode(t('paint.mode', { layer: this.label(layer) })));
    const tool = (erase: boolean) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'paint-tool' + (this.erase === erase ? ' active' : '') });
      b.append(icon(erase ? 'eraser' : 'brush'), Object.assign(document.createElement('span'), { textContent: t(erase ? 'paint.eraser' : 'paint.brush') }));
      b.title = t(erase ? 'paint.eraserHint' : 'paint.brushHint');
      b.setAttribute('aria-label', t(erase ? 'paint.eraser' : 'paint.brush'));
      b.setAttribute('aria-pressed', String(this.erase === erase));
      b.addEventListener('click', () => {
        this.erase = erase;
        this.render();
      });
      return b;
    };
    const size = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.001', className: 'paint-size' });
    size.title = t('paint.sizeHint');
    size.setAttribute('aria-label', t('paint.size'));
    // Échelle logarithmique : on règle aussi finement les petits pinceaux que les grands.
    const toSlider = (s: number) => Math.log(s / MIN_BRUSH) / Math.log(MAX_BRUSH / MIN_BRUSH);
    size.value = String(toSlider(this.size));
    size.addEventListener('input', () => this.setSize(MIN_BRUSH * (MAX_BRUSH / MIN_BRUSH) ** Number(size.value), false));
    const sizeLabel = Object.assign(document.createElement('label'), { className: 'paint-size-row' });
    sizeLabel.append(Object.assign(document.createElement('span'), { textContent: t('paint.size') }), size);
    const done = Object.assign(document.createElement('button'), { type: 'button', className: 'paint-done primary', textContent: t('paint.done') });
    done.addEventListener('click', () => this.stop());
    const hint = Object.assign(document.createElement('span'), { className: 'paint-hint', textContent: t('paint.hint') });
    const touchHint = Object.assign(document.createElement('span'), { className: 'paint-hint-touch', textContent: t('paint.hintTouch') });
    this.bar.append(title, tool(false), tool(true), sizeLabel, done, hint, touchHint);
  }

  private setSize(size: number, syncSlider = true) {
    this.size = Math.min(MAX_BRUSH, Math.max(MIN_BRUSH, size));
    storage.set(SIZE_KEY, String(this.size));
    if (syncSlider) {
      const slider = this.bar.querySelector<HTMLInputElement>('.paint-size');
      if (slider) slider.value = String(Math.log(this.size / MIN_BRUSH) / Math.log(MAX_BRUSH / MIN_BRUSH));
    }
  }

  // ---------------------------------------------------------------- souris, doigts, clavier

  /** L'événement vient du rendu lui-même, pas d'un bouton posé dessus (barre du pinceau, outils). */
  private onCanvas(e: Event) {
    return e.target === this.app.viewer.renderer.domElement;
  }

  private down(e: PointerEvent) {
    // Clic sur la barre ou un autre bouton par-dessus la vue : il lui revient (avant, la planète dessous était peinte).
    if (!this.layer || !this.onCanvas(e)) return;
    if (e.pointerType === 'touch') this.touches.add(e.pointerId);
    // Deuxième doigt : le coup en cours est abandonné, les deux doigts tournent et zooment.
    if (this.touches.size > 1) {
      if (this.stroke) this.cancelStroke();
      return;
    }
    // Clic molette : la caméra tourne (pas de défilement automatique du navigateur).
    if (e.pointerType === 'mouse' && e.button === 1) e.preventDefault();
    if (this.stroke || (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2)) return;
    const at = this.editor.surfaceAt(e.clientX, e.clientY);
    // À côté de la planète : la caméra tourne, comme hors du mode.
    if (!at) return;
    // Souris : le coup garde le pointeur (la caméra ne tourne pas). Doigt : la caméra le voit aussi (pincer).
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      e.preventDefault();
      e.stopPropagation();
      this.viewport.setPointerCapture?.(e.pointerId);
    }
    const erase = this.erase || e.button === 2;
    this.editor.beginStroke(this.layer, erase, this.size);
    this.editor.extendStroke(at);
    this.editor.showBrush(at, this.size, erase);
    this.stroke = { pointerId: e.pointerId, last: at, points: 1 };
    this.strokeErase = erase;
  }

  private move(e: PointerEvent) {
    if (!this.layer) return;
    const at = this.editor.surfaceAt(e.clientX, e.clientY);
    if (!this.stroke) {
      if (!this.onCanvas(e)) return this.editor.showBrush(null, 0, false);
      // Survol : le cercle du pinceau suit la souris (pas pendant un glissement de la caméra).
      if (!e.buttons || e.pointerType !== 'mouse') this.editor.showBrush(e.pointerType === 'mouse' ? at : null, this.size, this.erase);
      return;
    }
    if (e.pointerId !== this.stroke.pointerId) return;
    if (e.pointerType !== 'touch') e.stopPropagation();
    if (!at) return;
    this.editor.showBrush(at, this.size, this.strokeErase);
    if (angle(at, this.stroke.last) < this.size * SPACING) return;
    // Coup très long : il se termine et un autre commence (plafond de points par coup).
    if (this.stroke.points >= MAX_STROKE_POINTS - 1) {
      this.finishStroke();
      this.editor.beginStroke(this.layer, this.strokeErase, this.size);
      this.stroke = { pointerId: e.pointerId, last: at, points: 0 };
    }
    this.editor.extendStroke(at);
    this.stroke.last = at;
    this.stroke.points++;
  }

  private up(e: PointerEvent) {
    this.touches.delete(e.pointerId);
    if (!this.stroke || e.pointerId !== this.stroke.pointerId) return;
    if (e.pointerType !== 'touch') e.stopPropagation();
    if (e.type === 'pointercancel') this.cancelStroke();
    else this.finishStroke();
    if (e.pointerType !== 'mouse') this.editor.showBrush(null, 0, false);
  }

  private wheel(e: WheelEvent) {
    if (!this.layer || !(e.ctrlKey || e.metaKey) || !this.onCanvas(e)) return;
    // Ctrl + molette : taille du pinceau (pas le zoom de la page, ni celui de la caméra).
    e.preventDefault();
    e.stopPropagation();
    this.setSize(this.size * Math.exp(-e.deltaY * 0.0015));
    const at = this.editor.surfaceAt(e.clientX, e.clientY);
    this.editor.showBrush(at, this.size, this.erase);
  }

  private key(e: KeyboardEvent) {
    if (!this.layer) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'text') || target.isContentEditable)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stop();
    } else if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      this.setSize(this.size * (e.key === ']' ? 1.25 : 0.8));
    }
  }

  // ---------------------------------------------------------------- coups

  private cancelStroke() {
    this.stroke = null;
    this.editor.cancelStroke();
  }

  /** Range le coup dans la fiche : une étape d'annulation, rendu complet ensuite. */
  private finishStroke() {
    this.stroke = null;
    const stroke = this.editor.endStroke();
    if (!stroke) return;
    const params = this.app.state().params as unknown as PlanetParams;
    let paint: Paint = { strokes: [...params.paint.strokes, stroke], base: params.paint.base, hidden: params.paint.hidden.filter((l) => l !== stroke.layer) };
    const before = paintPoints(paint);
    paint = consolidate(paint);
    if (paintPoints(paint) < before) toast(t('paint.merged'));
    this.commit(paint, true);
  }

  /**
   * Nouvelle retouche dans la fiche affichée (coup, œil, effacement). `drawn` : la carte affichée la montre
   * déjà (coup qu'on vient de tracer) ; sinon elle sera refaite.
   */
  private commit(paint: Paint, drawn = false) {
    const s = this.app.state();
    if (drawn) this.editor.planet.paint.adopt(paint);
    this.app.setObject(s.id, s.name, { ...s.params, paint } as unknown as Params, true);
    this.app.undo.commit(s);
  }

  // ---------------------------------------------------------------- retouches d'une couche (réglages)

  /** Part peinte et gommée d'une couche, et si elle est masquée ; null sans retouche. */
  info(params: Params, layer: PaintLayer): { added: number; erased: number; hidden: boolean } | null {
    const paint = (params as unknown as PlanetParams).paint;
    if (!paint || !(paint.base[layer] || paint.strokes.some((s) => s.layer === layer))) return null;
    return { ...this.editor.planet.paint.coverage(paint, layer), hidden: paint.hidden.includes(layer) };
  }

  /** Œil : retouches de la couche affichées ou masquées (rien n'est effacé). */
  toggle(layer: PaintLayer) {
    const paint = (this.app.state().params as unknown as PlanetParams).paint;
    const hidden = paint.hidden.includes(layer) ? paint.hidden.filter((l) => l !== layer) : [...paint.hidden, layer];
    this.commit({ ...paint, hidden });
  }

  /** Efface les retouches de la couche (annulable). */
  clear(layer: PaintLayer) {
    this.commit(clearLayer((this.app.state().params as unknown as PlanetParams).paint, layer));
  }
}
