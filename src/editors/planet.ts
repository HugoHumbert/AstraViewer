import * as THREE from 'three';
import { planetSpec, type PlanetParams } from '../../shared/planet.ts';
import { moonPlacement } from '../../shared/moons.ts';
import type { Params } from '../../shared/spec.ts';
import { PlanetObject } from '../render/planet/PlanetObject.ts';
import { exportPlanetGlb, fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

export class PlanetEditor implements Editor {
  readonly type = 'planet';
  readonly spec = planetSpec;
  get texts() {
    return editorTexts('planet');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb-4k', label: t('export.glbTextures', { k: 4 }) },
      ...(this.ctx.exports().planetTextures >= 8192 ? [{ id: 'glb-8k', label: t('export.glbTextures', { k: 8 }) }] : []),
    ];
  }

  readonly usesLightDirection = true;
  readonly usesBackground = true;
  readonly planet: PlanetObject;
  private params: PlanetParams | null = null;

  constructor(private ctx: EditorContext) {
    this.planet = new PlanetObject(ctx.viewer.renderer);
    this.planet.visible = false;
    ctx.viewer.scene.add(this.planet);
    ctx.viewer.onTick((dt) => this.planet.visible && this.planet.tick(dt, ctx.viewer.sunDir, ctx.viewer.sunColor));
  }

  activate() {
    this.ctx.viewer.setCameraMode('orbit', { min: 1.25, max: 40 });
    this.planet.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
  }

  deactivate() {
    this.planet.visible = false;
  }

  update(params: Params, draft: boolean) {
    const before = this.params?.moons.length ?? 0;
    this.params = params as unknown as PlanetParams;
    const q = this.ctx.quality();
    this.planet.update(this.params, draft ? q.planetDraft : q.planetPreview);
    this.ctx.viewer.setShadowExtent(this.planet.extent);
    if (this.params.moons.length > before) this.frameMoons();
  }

  /** Lune sous un point de l'écran (coordonnées de la page), ou -1. */
  moonAt(clientX: number, clientY: number): number {
    if (!this.planet.visible || !this.params?.moons.length) return -1;
    const rect = this.ctx.viewer.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.ctx.viewer.camera);
    return this.planet.pickMoon(ray.ray);
  }

  /** Des lunes viennent d'apparaître : on recule la caméra, si besoin, pour qu'elles tiennent dans l'image. */
  private frameMoons() {
    const far = this.params!.moons.reduce((m, x) => {
      const { radius, position } = moonPlacement(x, this.params!.radiusKm);
      return Math.max(m, Math.hypot(...position) + radius);
    }, 0);
    const { camera, controls } = this.ctx.viewer;
    // Les lunes sont sur les côtés : c'est le champ horizontal qui compte (le plus étroit des deux).
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const need = Math.min(controls.maxDistance, (far * 1.1) / (tanV * Math.min(1, camera.aspect)) + 0.5);
    if (camera.position.length() < need) {
      camera.position.setLength(need);
      controls.update();
    }
  }

  /** Image d'export : textures recalculées en haute résolution, puis rendu suréchantillonné. */
  private async captureHd(width: number, height: number): Promise<Blob> {
    const p = this.params!;
    this.planet.update(p, this.ctx.exports().planetTextures);
    try {
      return await this.ctx.viewer.capture(width, height);
    } finally {
      this.planet.update(p, this.ctx.quality().planetPreview);
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.captureHd(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.captureHd(3840, 2160), filename: `${base}_4k.png` };
      case 'glb-4k':
      case 'glb-8k':
        return { blob: await exportPlanetGlb(this.planet, name, id === 'glb-8k' ? 8192 : 4096, this.ctx.quality().planetPreview), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
