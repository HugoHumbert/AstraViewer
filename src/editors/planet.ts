import { planetSpec, type PlanetParams } from '../../shared/planet.ts';
import { defaults, type Params } from '../../shared/spec.ts';
import { skyboxSpec, type SkyboxParams } from '../../shared/skybox.ts';
import { PlanetObject } from '../render/planet/PlanetObject.ts';
import { exportPlanetGlb, fileName } from '../export/planet.ts';
import type { Editor, EditorContext } from './types.ts';

export class PlanetEditor implements Editor {
  readonly type = 'planet';
  readonly spec = planetSpec;
  readonly texts = {
    tab: 'Planètes',
    newName: 'Nouvelle planète',
    newButton: '+ Nouvelle planète',
    empty: 'Aucune planète enregistrée.',
    placeholder: 'Une géante gazeuse violette aux bandes turbulentes, avec de fins anneaux glacés…',
  };
  readonly exports = [
    { id: 'png-1080', label: 'Image PNG 1920×1080' },
    { id: 'png-4k', label: 'Image PNG 3840×2160' },
    { id: 'glb-4k', label: 'Modèle GLB, textures 4K' },
    { id: 'glb-8k', label: 'Modèle GLB, textures 8K', desktopOnly: true },
  ];

  readonly planet: PlanetObject;
  /** Skybox affichée derrière la planète. */
  background: SkyboxParams = defaults(skyboxSpec) as unknown as SkyboxParams;
  private previewWidth: number;
  private draftWidth: number;
  private exportWidth: number;
  private params: PlanetParams | null = null;

  constructor(private ctx: EditorContext) {
    this.planet = new PlanetObject(ctx.viewer.renderer);
    this.planet.visible = false;
    ctx.viewer.scene.add(this.planet);
    ctx.viewer.onTick((dt) => this.planet.visible && this.planet.tick(dt, ctx.viewer.sunDir));
    this.previewWidth = ctx.mobile ? 1024 : 4096;
    this.draftWidth = ctx.mobile ? 512 : 1024;
    this.exportWidth = ctx.mobile ? 2048 : 8192;
  }

  activate() {
    this.ctx.viewer.setCameraMode('orbit');
    this.planet.visible = true;
    this.showBackground();
  }

  deactivate() {
    this.planet.visible = false;
  }

  setBackground(p: SkyboxParams) {
    this.background = p;
    if (this.planet.visible) this.showBackground();
  }

  private showBackground() {
    this.ctx.viewer.sky.update(this.background, this.ctx.mobile ? 1024 : 2048);
  }

  update(params: Params, draft: boolean) {
    this.params = params as unknown as PlanetParams;
    this.planet.update(this.params, draft ? this.draftWidth : this.previewWidth);
    this.ctx.viewer.setShadowExtent(this.planet.extent);
  }

  /** Image d'export : textures recalculées en haute résolution, puis rendu suréchantillonné. */
  private async captureHd(width: number, height: number): Promise<Blob> {
    const p = this.params!;
    this.planet.update(p, this.exportWidth);
    try {
      return await this.ctx.viewer.capture(width, height, this.ctx.mobile ? 1 : 2);
    } finally {
      this.planet.update(p, this.previewWidth);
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
        return { blob: await exportPlanetGlb(this.planet, name, id === 'glb-8k' ? 8192 : 4096, this.previewWidth), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
