import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { Viewer } from '../viewer.ts';
import type { ViewStage } from './ViewStage.ts';

/**
 * Déplacement des objets d'une vue à la souris (mode « Objets ») : clic sur un objet pour le choisir,
 * glisser l'objet pour le déplacer dans le plan de l'écran, molette pour l'éloigner ou le rapprocher (donc
 * changer sa taille), flèches de la poignée pour suivre un axe du cadrage (la bleue : la profondeur). Marche d'où que regarde la caméra :
 * le déplacement se fait dans la scène, puis `onMove` le convertit en position et taille dans le cadre.
 */
export class MoveTool {
  private readonly gizmo: TransformControls;
  private readonly proxy = new THREE.Object3D();
  private readonly raycaster = new THREE.Raycaster();
  /** Glissement de l'objet lui-même : plan face à la caméra et écart entre le point saisi et le centre. */
  private drag: { plane: THREE.Plane; offset: THREE.Vector3 } | null = null;
  private down: { x: number; y: number } | null = null;
  private active = false;
  private wheelEnd = 0;
  selected = -1;

  constructor(
    private viewer: Viewer,
    private stage: ViewStage,
    /** Nouveau centre de l'objet choisi ; `done` à la fin du geste. */
    private onMove: (index: number, center: THREE.Vector3, done: boolean) => void,
    private onSelect: (index: number) => void,
  ) {
    const canvas = viewer.renderer.domElement;
    this.gizmo = new TransformControls(viewer.camera, canvas);
    this.gizmo.setSpace('world');
    this.gizmo.setSize(0.9);
    this.gizmo.enabled = false;
    viewer.overlay.add(this.proxy, this.gizmo.getHelper());
    this.gizmo.addEventListener('objectChange', () => this.selected >= 0 && this.onMove(this.selected, this.proxy.position, false));
    this.gizmo.addEventListener('mouseUp', () => this.selected >= 0 && this.onMove(this.selected, this.proxy.position, true));

    // Phase de capture : avant les contrôles de la caméra, qui ne doivent pas tourner pendant le geste.
    canvas.addEventListener('pointerdown', (e) => this.pointerDown(e), { capture: true });
    canvas.addEventListener('pointermove', (e) => this.pointerMove(e));
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    // Avant le vol de la caméra (même élément, enregistré plus tôt) : la molette sur l'objet choisi le recule.
    canvas.addEventListener('wheel', (e) => this.wheel(e), { capture: true, passive: false });
    window.addEventListener('keydown', (e) => {
      if (this.active && e.key === 'Escape' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) this.select(-1);
    });
  }

  /** Mode « Objets » actif (sinon la souris ne fait que regarder). */
  setActive(on: boolean) {
    this.active = on;
    this.gizmo.enabled = on;
    if (!on) this.select(-1);
  }

  select(index: number) {
    if (index === this.selected) return;
    this.selected = index;
    if (index >= 0) this.gizmo.attach(this.proxy);
    else this.gizmo.detach();
    this.refresh();
    this.onSelect(index);
  }

  /** Après une mise à jour de la vue : la poignée suit l'objet (ou disparaît s'il n'existe plus). */
  refresh() {
    if (this.selected < 0) return;
    const c = this.stage.centerOf(this.selected);
    if (!c) return this.select(-1);
    this.proxy.position.copy(c);
  }

  private ray(e: MouseEvent): THREE.Ray {
    const r = this.viewer.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.viewer.camera);
    return this.raycaster.ray;
  }

  private pointerDown(e: PointerEvent) {
    if (!this.active || e.button !== 0) return;
    this.down = { x: e.clientX, y: e.clientY };
    // Une flèche de la poignée sous la souris : TransformControls s'en charge.
    if (this.gizmo.axis) {
      this.viewer.controls.enabled = false;
      return;
    }
    const index = this.stage.pick(this.ray(e));
    if (index < 0) return;
    this.select(index);
    const center = this.stage.centerOf(index)!;
    const normal = this.viewer.camera.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, center);
    const hit = this.ray(e).intersectPlane(plane, new THREE.Vector3());
    if (!hit) return;
    this.drag = { plane, offset: center.sub(hit) };
    this.viewer.controls.enabled = false;
  }

  private pointerMove(e: PointerEvent) {
    if (!this.active) return;
    const canvas = this.viewer.renderer.domElement;
    if (this.drag) {
      const hit = this.ray(e).intersectPlane(this.drag.plane, new THREE.Vector3());
      if (hit) this.onMove(this.selected, hit.add(this.drag.offset), false);
      return;
    }
    if (!e.buttons) canvas.style.cursor = this.gizmo.axis ? '' : this.stage.pick(this.ray(e)) >= 0 ? 'grab' : '';
  }

  /** Éloigne (molette vers soi) ou rapproche l'objet choisi, le long de la ligne qui le relie à la caméra. */
  private wheel(e: WheelEvent) {
    if (!this.active || this.selected < 0 || this.stage.pick(this.ray(e)) !== this.selected) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const eye = this.viewer.camera.position;
    const center = this.stage.centerOf(this.selected)!;
    const k = e.deltaY > 0 ? 1.08 : 1 / 1.08;
    this.onMove(this.selected, center.sub(eye).multiplyScalar(k).add(eye), false);
    clearTimeout(this.wheelEnd);
    this.wheelEnd = window.setTimeout(() => this.selected >= 0 && this.onMove(this.selected, this.proxy.position, true), 250);
  }

  private pointerUp(e: PointerEvent) {
    if (!this.active) return;
    const click = this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 5;
    if (this.drag) this.onMove(this.selected, this.proxy.position, true);
    // Clic dans le vide : plus d'objet choisi.
    else if (click && !this.gizmo.axis && e.target === this.viewer.renderer.domElement && this.stage.pick(this.ray(e)) < 0) this.select(-1);
    this.drag = null;
    this.down = null;
    this.viewer.controls.enabled = true;
  }
}
