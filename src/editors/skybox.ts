import { zipSync } from 'fflate';
import { skyboxSpec, type SkyboxParams } from '../../shared/skybox.ts';
import type { Params } from '../../shared/spec.ts';
import { fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];

const canvasToPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encodage PNG impossible'))), 'image/png'));

export class SkyboxEditor implements Editor {
  readonly type = 'skybox';
  readonly spec = skyboxSpec;
  get texts() {
    return editorTexts('skybox');
  }
  get exports(): ExportOption[] {
    const k = this.hdrWidth / 1024;
    return [
      { id: 'hdr', label: t('export.hdr', { k }) },
      { id: 'png-pano', label: t('export.pngPano', { k }) },
      { id: 'cube', label: t('export.cube') },
      { id: 'png-view', label: t('export.view') },
    ];
  }
  readonly usesLightDirection = false;
  readonly usesBackground = false;

  private params: SkyboxParams | null = null;
  constructor(private ctx: EditorContext) {}

  private get hdrWidth() {
    return this.ctx.exports().skyPanorama;
  }

  activate() {
    this.ctx.viewer.setCameraMode('inside');
    if (this.params) this.ctx.viewer.sky.update(this.params, this.ctx.quality().skyPanorama);
  }

  deactivate() {}

  update(params: Params, draft: boolean) {
    this.params = params as unknown as SkyboxParams;
    this.ctx.viewer.sky.update(this.params, draft ? 1024 : this.ctx.quality().skyPanorama);
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    const sky = this.ctx.viewer.sky;
    const exposure = this.ctx.exposure();
    switch (id) {
      case 'hdr':
        return { blob: sky.exportHdr(this.hdrWidth), filename: `${base}.hdr` };
      case 'png-pano':
        return { blob: await canvasToPng(sky.exportCanvas(this.hdrWidth, this.hdrWidth / 2, -1, exposure)), filename: `${base}_panorama.png` };
      case 'cube': {
        const files: Record<string, Uint8Array> = {};
        for (let f = 0; f < 6; f++) {
          const png = await canvasToPng(sky.exportCanvas(2048, 2048, f, exposure));
          files[`${base}_${FACES[f]}.png`] = new Uint8Array(await png.arrayBuffer());
        }
        // Les PNG sont déjà compressés : on les range sans recompresser.
        return { blob: new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }), filename: `${base}_cubemap.zip` };
      }
      case 'png-view':
        return { blob: await this.ctx.viewer.capture(1920, 1080), filename: `${base}.png` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
