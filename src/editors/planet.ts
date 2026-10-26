import { planetSpec, type PlanetParams } from '../../shared/planet.ts';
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
      { id: 'glb-8k', label: t('export.glbTextures', { k: 8 }), desktopOnly: true },
    ];
  }

  readonly usesLightDirection = true;
  readonly usesBackground = true;
  readonly planet: PlanetObject;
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
    this.ctx.viewer.setCameraMode('orbit', { min: 1.25, max: 40 });
    this.planet.visible = true;
    this.ctx.viewer.sky.update(this.ctx.background(), this.ctx.mobile ? 2048 : 4096);
  }

  deactivate() {
    this.planet.visible = false;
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
