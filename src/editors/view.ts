import * as THREE from 'three';
import { specs, type ComposeResponse } from '../../shared/registry.ts';
import { sanitize, type Params } from '../../shared/spec.ts';
import type { ViewElement, ViewParams, ViewScene } from '../../shared/view.ts';
import { linkTo, NO_LINK, type SourceLink } from '../../shared/link.ts';
import { api } from '../api.ts';
import { planetTextureWidth, RADIUS, ViewStage } from '../render/view/ViewStage.ts';
import { placementOf, VIEW_ASPECT } from '../render/view/layout.ts';
import { MoveTool } from '../render/view/MoveTool.ts';
import { applyIcons } from '../ui/icons.ts';
import { fileName, buildPlanetExport, toGlb } from '../export/planet.ts';
import { buildSystemExport } from '../export/star.ts';
import { AsteroidField } from '../render/asteroids/AsteroidField.ts';
import type { AsteroidsParams } from '../../shared/asteroids.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption, type PromptRequest } from './types.ts';
import { t, type MessageKey } from '../i18n/index.ts';

/** Vue composée : une skybox et des objets placés à l'écran, créée et modifiée par prompt. */
export class ViewEditor implements Editor {
  readonly type = 'view';
  readonly spec = specs.view;
  readonly usesLightDirection = false;
  readonly usesBackground = false;
  get texts() {
    return editorTexts('view');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb-scene', label: t('export.glbScene') },
      { id: 'hdr', label: t('export.viewSky') },
    ];
  }

  readonly stage: ViewStage;
  private frame: HTMLElement;
  private tools: HTMLElement;
  private reframe!: HTMLButtonElement;
  private move: MoveTool;
  private params: ViewParams | null = null;
  /** Objet à choisir dès qu'il sera construit (ajouté à la main). */
  private pendingSelect = -1;
  /** Fiche modifiée à la souris (fin d'un déplacement d'objet) : à reporter dans l'état et les réglages. */
  onEdited: (params: Params) => void = () => {};

  constructor(private ctx: EditorContext) {
    this.stage = new ViewStage(ctx.viewer, ctx.quality);
    this.stage.visible = false;
    ctx.viewer.scene.add(this.stage);
    ctx.viewer.onTick((dt) => {
      if (!this.stage.visible) return;
      this.stage.tick(dt);
      this.placeFrame();
      this.reframe.hidden = this.atFraming();
    });
    this.frame = document.querySelector<HTMLElement>('.view-frame')!;
    this.move = new MoveTool(ctx.viewer, this.stage, (i, center, done) => this.moveElement(i, center, done), (i) => this.showSelection(i));
    this.tools = document.querySelector<HTMLElement>('#view-tools')!;
    applyIcons(this.tools);
    for (const b of this.tools.querySelectorAll<HTMLButtonElement>('[data-tool]')) b.addEventListener('click', () => this.setTool(b.dataset.tool as 'camera' | 'objects'));
    this.reframe = this.tools.querySelector<HTMLButtonElement>('#view-reframe')!;
    this.reframe.addEventListener('click', () => ctx.viewer.resetFly());
  }

  /** La caméra est au point de vue de la vue (origine, regard vers -z), celui des exports. */
  private atFraming(): boolean {
    const cam = this.ctx.viewer.camera;
    return cam.position.lengthSq() < 1e-3 && cam.getWorldDirection(new THREE.Vector3()).z < -0.99999;
  }

  /** Objet ajouté à la main : mode Objets, et il est choisi (prêt à être glissé). */
  selectSoon(index: number) {
    this.setTool('objects');
    this.pendingSelect = index;
  }

  /** Caméra : la souris fait regarder ; Objets : elle choisit et déplace les objets de la vue. */
  setTool(tool: 'camera' | 'objects') {
    for (const b of this.tools.querySelectorAll<HTMLButtonElement>('[data-tool]')) b.classList.toggle('active', b.dataset.tool === tool);
    this.frame.parentElement!.dataset.tool = tool;
    this.move.setActive(tool === 'objects');
  }

  /** Nouveau centre d'un objet déplacé à la souris : converti en position et taille dans le cadre. */
  private moveElement(i: number, center: THREE.Vector3, done: boolean) {
    const p = this.params;
    const e = p?.scene.elements[i];
    if (!p || !e) return;
    const place = placementOf(center, RADIUS, p.camera.fov);
    // Arrondi : des valeurs lisibles dans les réglages.
    if (place) for (const k of ['x', 'y', 'size'] as const) e[k] = Math.round(place[k] * 1000) / 1000;
    this.stage.update(p);
    // La poignée revient sur l'objet (bornes du cadre, objet passé derrière la caméra).
    this.move.refresh();
    if (done) this.onEdited(p as unknown as Params);
  }

  private showSelection(i: number) {
    const e = this.params?.scene.elements[i];
    const label = this.tools.querySelector<HTMLElement>('.view-selected')!;
    label.hidden = !e;
    label.textContent = e ? e.name : '';
  }

  activate() {
    const v = this.ctx.viewer;
    v.setCameraMode('fly');
    // Toujours depuis le point de vue du cadrage (on peut arriver d'un autre onglet en vol libre).
    v.resetFly();
    this.stage.invalidateSky();
    v.setFlySpeed(3);
    // Objets à des distances très diverses : pas d'ombres portées à cette échelle.
    v.sun.castShadow = false;
    this.stage.visible = true;
    this.frame.hidden = false;
    this.tools.hidden = false;
    this.setTool('camera');
  }

  deactivate() {
    this.stage.visible = false;
    this.stage.release();
    this.ctx.viewer.sun.castShadow = true;
    this.frame.hidden = true;
    this.tools.hidden = true;
    this.move.setActive(false);
  }

  qualityChanged() {
    this.stage.invalidate();
  }

  update(params: Params) {
    const first = !this.params;
    this.params = params as unknown as ViewParams;
    this.stage.update(this.params);
    if (this.pendingSelect >= 0) {
      this.move.select(this.pendingSelect);
      this.pendingSelect = -1;
    }
    this.move.refresh();
    this.showSelection(this.move.selected);
    if (first) this.ctx.viewer.resetFly();
  }

  /** Cadre 16:9 affiché dans la vue : ce qui sera dans l'image exportée. */
  private placeFrame() {
    const stage = this.frame.parentElement!;
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const w = Math.min(W, H * VIEW_ASPECT);
    const h = w / VIEW_ASPECT;
    Object.assign(this.frame.style, { width: `${w}px`, height: `${h}px`, left: `${(W - w) / 2}px`, top: `${(H - h) / 2}px` });
  }

  // ---------------------------------------------------------------- prompt

  /**
   * Composition par l'IA, puis création des objets manquants avec le générateur de leur type.
   * `progress` reçoit l'étape en cours (pour l'indicateur d'attente).
   */
  async prompt(req: PromptRequest, progress: (text: string) => void): Promise<{ name: string; params: Params }> {
    const current = req.current.params as unknown as ViewParams;
    const hasCurrent = current.scene.elements.length > 0;
    progress(t('view.composing', { model: req.model }));
    const res = await api.compose({
      prompt: req.prompt,
      provider: req.provider,
      model: req.model,
      nameIsPlaceholder: req.current.name === this.texts.newName,
      history: req.history,
      current: hasCurrent
        ? {
            name: req.current.name,
            skybox: current.scene.skybox.name,
            skyboxSourceId: current.scene.skybox.sourceId,
            elements: current.scene.elements.map((e) => ({ type: e.type, name: e.name, x: e.x, y: e.y, size: e.size, sourceId: e.sourceId })),
            lightFrom: current.scene.lightFrom,
            fov: current.camera.fov,
            light: current.light,
          }
        : undefined,
    });

    const toCreate =
      res.elements.filter((e) => e.description || e.edit).length + (res.skybox.description || res.skybox.edit ? 1 : 0);
    let step = 0;
    const create = async (type: string, description: string, label: string) => {
      step++;
      progress(t('view.creating', { step, total: toCreate, name: label }));
      const g = await api.generate({
        type,
        prompt: description,
        provider: req.provider,
        model: req.model,
        // Vraie création (pas une modification de l'objet par défaut : la « lune » serait une Terre retouchée).
      });
      return { name: label, params: g.params as Params };
    };
    // Retouche d'un objet repris : modification par son générateur (la graine est gardée), nom inchangé.
    const edit = async (type: string, source: { name: string; params: Params }, instruction: string) => {
      step++;
      progress(t('view.editing', { step, total: toCreate, name: source.name }));
      const g = await api.generate({
        type,
        prompt: instruction,
        provider: req.provider,
        model: req.model,
        current: { name: source.name, params: source.params },
      });
      return g.params as Params;
    };

    const skybox = await this.resolveSkybox(res, current, create);
    if (res.skybox.edit && !res.skybox.description) skybox.params = await edit('skybox', skybox, res.skybox.edit);
    const elements: ViewElement[] = [];
    for (const e of res.elements) {
      e.label ||= t(`type.${e.type}` as MessageKey);
      let source: { name: string; params: Params } & SourceLink;
      if (e.library) {
        const params = e.library.params as Params;
        source = { name: e.library.name, params, ...linkTo(e.library.id, e.library.updatedAt, params) };
      } else if (e.keep >= 0 && current.scene.elements[e.keep]?.type === e.type) {
        source = { ...current.scene.elements[e.keep] };
      } else source = { ...(await create(e.type, e.description ?? e.label, e.label)), ...NO_LINK };
      // Le lien est gardé : la copie retouchée apparaît « modifiée » par rapport à l'original.
      if (e.edit && !e.description) source.params = await edit(e.type, source, e.edit);
      elements.push({ ...source, type: e.type as ViewElement['type'], x: e.x, y: e.y, size: e.size });
    }
    // Une étoile n'éclaire la scène que si l'IA la désigne ; sinon la lumière suit la direction réglée.
    const lightFrom = elements[res.lightFrom]?.type === 'star' ? res.lightFrom : -1;

    const scene: ViewScene = { skybox, elements, lightFrom };
    const params = sanitize(this.spec, { camera: res.camera, light: res.light, scene });
    return { name: res.name || req.current.name, params };
  }

  private async resolveSkybox(
    res: ComposeResponse,
    current: ViewParams,
    create: (type: string, description: string, label: string) => Promise<{ name: string; params: Params }>,
  ): Promise<ViewScene['skybox']> {
    const s = res.skybox;
    if (s.library) {
      const params = s.library.params as Params;
      return { name: s.library.name, params, ...linkTo(s.library.id, s.library.updatedAt, params) };
    }
    if (s.keep || !s.description) return { ...current.scene.skybox };
    return { ...(await create('skybox', s.description, t('view.skyName'))), ...NO_LINK };
  }

  // ---------------------------------------------------------------- exports

  /** Image : textures des planètes recalculées en haute résolution le temps de la capture. */
  private async captureHd(width: number, height: number): Promise<Blob> {
    // Chaque planète reçoit la résolution que demande sa taille dans l'image finale (pas 8K pour une lune lointaine).
    const max = this.ctx.exports().planetTextures;
    for (const b of this.stage.planets) b.object.update(b.object.params, planetTextureWidth(b.element.size, max, height));
    try {
      return await this.ctx.viewer.capture(width, height);
    } finally {
      this.stage.restorePlanetTextures();
    }
  }

  /**
   * Scène GLB : planètes et étoiles à leur place, champ d'astéroïdes (un bloc), caméra et
   * lumière. La skybox s'exporte à part (panorama HDR) ; le trou noir n'est pas exportable.
   */
  private async exportScene(name: string): Promise<Blob> {
    const p = this.params!;
    const root = new THREE.Group();
    root.name = name;
    const disposers: (() => void)[] = [];
    const textures = Math.min(4096, this.ctx.exports().planetTextures);
    try {
      for (const b of this.stage.planets) {
        const built = buildPlanetExport(b.object, b.element.name, textures);
        built.root.position.copy(b.object.position);
        built.root.scale.copy(b.object.scale);
        root.add(built.root);
        disposers.push(built.dispose);
      }
      for (const b of this.stage.stars) {
        const built = buildSystemExport(b.object, b.element.name, 2048);
        built.root.position.copy(b.object.position);
        built.root.scale.copy(b.object.scale);
        root.add(built.root);
        disposers.push(built.dispose);
      }
      const field = this.stage.asteroidField;
      if (field) {
        const block = new AsteroidField();
        block.name = field.element.name;
        block.build(field.element.params as unknown as AsteroidsParams, { maxRocks: Infinity, detail: [4, 3, 2], dust: false });
        root.add(block);
        disposers.push(() => block.dispose());
      }
      // Caméra du cadrage (16:9) et lumière principale (KHR_lights_punctual).
      const camera = new THREE.PerspectiveCamera(p.camera.fov, VIEW_ASPECT, 0.01, 5000);
      camera.name = 'camera';
      root.add(camera);
      const sun = new THREE.DirectionalLight(0xffffff, 3.2);
      sun.name = 'soleil';
      sun.position.copy(this.ctx.viewer.sunDir).multiplyScalar(50);
      root.add(sun, sun.target);
      root.userData = { astraviewer: { type: 'view', name, camera: p.camera, skybox: p.scene.skybox.name, note: 'Skybox : exporter le panorama HDR séparément.' } };
      return await toGlb(root);
    } finally {
      for (const d of disposers) d();
      this.stage.restorePlanetTextures();
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.captureHd(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.captureHd(3840, 2160), filename: `${base}_4k.png` };
      case 'glb-scene':
        return { blob: await this.exportScene(name), filename: `${base}.glb` };
      case 'hdr':
        return { blob: this.ctx.viewer.sky.exportHdr(this.ctx.exports().skyPanorama), filename: `${base}_fond.hdr` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
