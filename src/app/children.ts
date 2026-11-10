import type { Params } from '../../shared/spec.ts';
import type { PlanetParams } from '../../shared/planet.ts';
import type { StarParams } from '../../shared/star.ts';
import { t } from '../i18n/index.ts';
import { choose } from '../ui/dialog.ts';
import { $ } from '../ui/dom.ts';
import type { PlanetEditor } from '../editors/planet.ts';
import type { StarEditor } from '../editors/star.ts';
import type { App, HistoryEntry, State } from './types.ts';

export type ChildKind = 'moon' | 'companion';

/**
 * Édition d'un astre « enfant » : une lune (affichée comme une planète dans l'onglet Planètes) ou un
 * compagnon d'étoile (onglet Étoiles, ou Trous noirs pour un trou noir). L'objet parent (et sa caméra)
 * attend ici, et reprend l'enfant modifié au retour. Un enfant ouvert dans un autre onglet que son
 * parent y remplace l'objet affiché, qui attend dans `displaced` et revient au retour.
 */
export interface ChildEdit {
  kind: ChildKind;
  parentType: string;
  childType: string;
  index: number;
  parent: { id: string | null; name: string; params: Params; dirty: boolean; history: HistoryEntry[] };
  displaced: State | null;
  camera: [number, number, number];
}

const PARENT_OF: Record<ChildKind, string> = { moon: 'planet', companion: 'star' };

/** Liste des enfants d'une fiche parente (lunes ou compagnons). */
const childrenOf = (kind: ChildKind, params: Params) =>
  (kind === 'moon' ? (params as unknown as PlanetParams).moons : (params as unknown as StarParams).companions) as { name: string; kind?: string; params: unknown }[];

export class Children {
  /** Enfant en cours d'édition, sinon null. */
  current: ChildEdit | null = null;

  constructor(private app: App, planetEditor: PlanetEditor, starEditor: StarEditor) {
    // Clic sur une lune ou un compagnon dans la vue : il s'ouvre dans l'éditeur (un glissement fait tourner la caméra).
    const canvas = app.viewer.renderer.domElement;
    let down: { x: number; y: number; time: number } | null = null;
    const childUnder = (e: PointerEvent): { kind: ChildKind; index: number } | null => {
      if (this.current) return null;
      const type = app.editor.type;
      const index = type === 'planet' ? planetEditor.moonAt(e.clientX, e.clientY) : type === 'star' ? starEditor.companionAt(e.clientX, e.clientY) : -1;
      return index >= 0 ? { kind: type === 'planet' ? 'moon' : 'companion', index } : null;
    };
    canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, time: performance.now() }));
    canvas.addEventListener('pointerup', (e) => {
      const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5 && performance.now() - down.time < 400;
      down = null;
      if (!click) return;
      const hit = childUnder(e);
      if (hit) this.open(hit.kind, hit.index);
    });
    canvas.addEventListener('pointermove', (e) => {
      // Vues : le curseur est celui de l'outil de déplacement.
      if (e.buttons || app.editor.type === 'view') return;
      const hit = childUnder(e);
      canvas.style.cursor = hit ? 'pointer' : '';
      canvas.title = hit ? t(hit.kind === 'moon' ? 'moon.clickToEdit' : 'companion.clickToEdit') : '';
    });
  }

  /** Un enfant est ouvert dans l'onglet `type` (par défaut l'onglet affiché). */
  editing(type = this.app.editor.type) {
    return this.current?.childType === type;
  }

  /**
   * On quitte l'objet affiché de l'onglet `type` : faut-il aussi compter le parent mis de côté (enfant
   * ouvert dans l'onglet de son parent) ? `abandon` oublie ensuite l'édition de l'enfant.
   */
  parentDirty(type: string) {
    return this.editing(type) && this.current!.parentType === type && this.current!.parent.dirty;
  }

  abandon(type: string) {
    if (!this.editing(type)) return;
    this.current = null;
    this.renderBanner();
  }

  /** Ouvre une lune ou un compagnon de l'objet affiché dans l'éditeur ; propose d'abord d'enregistrer le parent. */
  async open(kind: ChildKind, index: number) {
    const app = this.app;
    const parentType = PARENT_OF[kind];
    if (app.editor.type !== parentType || this.current) return;
    const s = app.state();
    const child = childrenOf(kind, s.params)[index];
    if (!child) return;
    if (s.dirty || s.id === null) {
      const choice = await choose(t(kind === 'moon' ? 'moon.saveFirst' : 'companion.saveFirst', { name: s.name }), [
        { value: 'save', label: t(kind === 'moon' ? 'moon.saveAndEdit' : 'companion.saveAndEdit'), primary: true },
        { value: 'edit', label: t('moon.editWithoutSaving') },
        { value: 'cancel', label: t('moon.cancel') },
      ]);
      if (choice === null || choice === 'cancel') return;
      if (choice === 'save' && !(await app.save())) return;
    }
    // Une lune est une planète ; un compagnon, une étoile ou un trou noir.
    const childType = kind === 'moon' ? 'planet' : child.kind!;
    // Retouches du parent encore en attente : une étape de sa pile (retrouvée au retour).
    app.undo.commit(s);
    const cam = app.viewer.camera.position;
    this.current = {
      kind,
      parentType,
      childType,
      index,
      parent: { id: s.id, name: s.name, params: structuredClone(s.params), dirty: s.dirty, history: s.history },
      displaced: childType === parentType ? null : app.states[childType],
      camera: [cam.x, cam.y, cam.z],
    };
    if (childType === parentType) {
      s.history = [];
      app.setObject(null, child.name, child.params as Params, false);
    } else {
      app.states[childType] = { id: null, name: child.name, params: child.params as Params, dirty: false, history: [] };
      app.switchEditor(childType);
    }
    app.renderHistory();
    // L'enfant est affiché seul : on le regarde de près.
    app.viewer.camera.position.setLength({ planet: 4.2, star: 5.5, blackhole: 12 }[childType] ?? 5);
    app.viewer.controls.update();
    this.renderBanner();
  }

  /** Revient au parent, avec l'enfant tel qu'il a été modifié. */
  close() {
    if (!this.current) return;
    const app = this.app;
    const { kind, parentType, childType, parent, index, displaced, camera } = this.current;
    const child = app.states[childType];
    const params = structuredClone(parent.params);
    const item = childrenOf(kind, params)[index];
    if (item) {
      item.name = child.name.trim() || item.name;
      item.params = structuredClone(child.params);
    }
    const changed = child.dirty;
    this.current = null;
    // L'objet que l'enfant avait remplacé dans son onglet y revient.
    if (displaced) app.states[childType] = displaced;
    if (app.editor.type !== parentType) app.switchEditor(parentType);
    app.state().history = parent.history;
    app.setObject(parent.id, parent.name, params, parent.dirty || changed);
    // Rendu du parent tout de suite : « Enregistrer » capture sa vignette juste après (elle montrait l'enfant).
    app.flushBake();
    app.viewer.camera.position.set(...camera);
    app.viewer.controls.update();
    app.renderHistory();
    this.renderBanner();
  }

  /** Bandeau « Lune X de la planète Y · ← Retour » au-dessus de la vue. */
  renderBanner() {
    const banner = $('#moon-banner');
    const c = this.current;
    banner.hidden = !(c && this.editing());
    if (banner.hidden || !c) return;
    const name = this.app.state().name;
    const parent = c.parent.name;
    banner.replaceChildren(
      Object.assign(document.createElement('span'), {
        textContent: c.kind === 'moon' ? t('moon.banner', { moon: name, planet: parent }) : t('companion.banner', { name, star: parent }),
      }),
    );
    const back = Object.assign(document.createElement('button'), { className: 'primary small', textContent: t('moon.back', { planet: parent }) });
    back.addEventListener('click', () => this.close());
    banner.append(back);
  }
}
