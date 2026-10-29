import * as THREE from 'three';
import { starSpec, type StarParams } from '../../shared/star.ts';
import type { Params } from '../../shared/spec.ts';
import type { StarObject } from '../render/star/StarObject.ts';
import { StarSystem } from '../render/star/StarSystem.ts';
import { fileName, toGlb } from '../export/planet.ts';
import { buildSystemExport } from '../export/star.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

export class StarEditor implements Editor {
  readonly type = 'star';
  readonly spec = starSpec;
  get texts() {
    return editorTexts('star');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb-4k', label: t('export.glbEmissive') },
    ];
  }
  readonly usesLightDirection = false;
  readonly usesBackground = true;

  /** L'étoile et ses compagnons. */
  readonly system: StarSystem;
  private params: StarParams | null = null;
  private active = false;

  constructor(private ctx: EditorContext) {
    this.system = new StarSystem(ctx.viewer, ctx.quality);
    this.system.visible = false;
    this.system.overlay.visible = false;
    ctx.viewer.scene.add(this.system, this.system.overlay);
    ctx.viewer.onTick((dt) => {
      if (!this.active) return;
      this.system.tick(dt, ctx.viewer.camera);
      // Un trou noir compagnon redessine tout le fond (déformé) : la skybox directe est alors masquée.
      ctx.viewer.sky.visible = !this.system.hasBlackhole;
    });
  }

  /** L'étoile principale. */
  get star(): StarObject {
    return this.system.main;
  }

  activate() {
    this.ctx.viewer.setCameraMode('orbit', { min: 1.25, max: 80 });
    this.active = true;
    this.system.visible = true;
    this.system.overlay.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
    this.system.refreshSky();
  }

  deactivate() {
    this.active = false;
    this.system.visible = false;
    this.system.overlay.visible = false;
    this.ctx.viewer.sky.visible = true;
  }

  backgroundChanged() {
    this.system.refreshSky();
  }

  qualityChanged() {
    this.system.setQuality(this.ctx.quality());
  }

  update(params: Params) {
    const first = !this.params;
    const before = this.params?.companions.length ?? 0;
    this.params = params as unknown as StarParams;
    this.system.update(this.params);
    if (first) this.ctx.viewer.fitDistance(this.system.extent);
    else if (this.params.companions.length > before) this.frameSystem();
  }

  /** Compagnon sous un point de l'écran (coordonnées de la page), ou -1. */
  companionAt(clientX: number, clientY: number): number {
    if (!this.active || !this.params?.companions.length) return -1;
    const rect = this.ctx.viewer.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.ctx.viewer.camera);
    return this.system.pick(ray.ray);
  }

  /** Un compagnon vient d'apparaître : on recule la caméra, si besoin, pour que tout le système tienne dans l'image. */
  private frameSystem() {
    const { camera, controls } = this.ctx.viewer;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const need = Math.min(controls.maxDistance, (this.system.extent * 1.1) / (tanV * Math.min(1, camera.aspect)) + 0.5);
    if (camera.position.length() < need) {
      camera.position.setLength(need);
      controls.update();
    }
  }

  /** GLB : sphères émissives (étoile et étoiles compagnes) ; couronne et effets de lentille en extras. */
  private async exportGlb(name: string, width: number): Promise<Blob> {
    const built = buildSystemExport(this.system, name, width);
    try {
      return await toGlb(built.root);
    } finally {
      built.dispose();
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    // Un trou noir compagnon lance des rayons : pas de suréchantillonnage (comme l'éditeur des trous noirs).
    const samples = this.system.hasBlackhole ? 1 : undefined;
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080, samples), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160, samples), filename: `${base}_4k.png` };
      case 'glb-4k':
        return { blob: await this.exportGlb(name, 4096), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
