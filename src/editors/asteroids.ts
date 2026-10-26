import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { asteroidsSpec, type AsteroidsParams } from '../../shared/asteroids.ts';
import type { Params } from '../../shared/spec.ts';
import { AsteroidField } from '../render/asteroids/AsteroidField.ts';
import { fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

export class AsteroidsEditor implements Editor {
  readonly type = 'asteroids';
  readonly spec = asteroidsSpec;
  readonly usesLightDirection = true;
  readonly usesBackground = true;
  get texts() {
    return editorTexts('asteroids');
  }
  get exports(): ExportOption[] {
    return [
      { id: 'png-1080', label: t('export.png1080') },
      { id: 'png-4k', label: t('export.png4k') },
      { id: 'glb', label: t('export.glbInstances') },
    ];
  }

  readonly field = new AsteroidField();
  /** Remplissage très faible à l'opposé du soleil : les faces à l'ombre ne sont pas un trou noir. */
  private fill = new THREE.DirectionalLight(0x9fb4d6, 0.25);
  private params: AsteroidsParams | null = null;

  constructor(private ctx: EditorContext) {
    this.field.visible = false;
    ctx.viewer.scene.add(this.field);
    this.fill.visible = false;
    ctx.viewer.scene.add(this.fill);
    ctx.viewer.onTick((dt) => {
      if (!this.field.visible) return;
      this.field.tick(dt);
      this.fill.position.copy(ctx.viewer.sunDir).multiplyScalar(-20);
    });
  }

  activate() {
    const v = this.ctx.viewer;
    v.setCameraMode('orbit', { min: 0.3, max: 120, pan: true });
    v.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
    this.field.visible = true;
    this.fill.visible = true;
  }

  deactivate() {
    this.field.visible = false;
    this.fill.visible = false;
  }

  update(params: Params, draft: boolean) {
    const first = !this.params;
    this.params = params as unknown as AsteroidsParams;
    const q = this.ctx.quality();
    // Pendant un glissement de curseur : formes simplifiées, reconstruites en détail ensuite.
    const [big, mid, small] = q.asteroidDetail;
    this.field.build(this.params, {
      maxRocks: q.asteroidMax,
      detail: draft ? [mid, small, 1] : [big, mid, small],
      surfaceDetail: true,
    });
    const v = this.ctx.viewer;
    v.setShadowExtent(this.field.extent);
    if (first) {
      // Vue de trois quarts, un peu au-dessus du plan de la ceinture.
      const e = this.field.extent;
      v.camera.position.set(0, e * 0.35, e * 1.25);
      v.fitDistance(e);
    }
  }

  /** GLB : tous les rochers (même ceux masqués à l'écran), en instances (EXT_mesh_gpu_instancing). */
  private async exportGlb(name: string): Promise<Blob> {
    const p = this.params!;
    const full = new AsteroidField();
    full.name = name;
    // La poussière est un effet d'affichage : ses réglages partent dans les extras.
    full.build(p, { maxRocks: Infinity, detail: [5, 4, 2], dust: false }, p.layout.count);
    full.userData = {
      astraviewer: {
        type: 'asteroids',
        name,
        params: p,
        dust: p.dust.amount > 0 ? { amount: p.dust.amount, color: p.dust.color } : null,
        unit: 'unités de scène AstraViewer',
      },
    };
    try {
      const glb = (await new GLTFExporter().parseAsync(full, { binary: true })) as ArrayBuffer;
      return new Blob([glb], { type: 'model/gltf-binary' });
    } finally {
      full.dispose();
    }
  }

  async export(id: string, name: string) {
    const base = fileName(name);
    switch (id) {
      case 'png-1080':
        return { blob: await this.ctx.viewer.capture(1920, 1080), filename: `${base}.png` };
      case 'png-4k':
        return { blob: await this.ctx.viewer.capture(3840, 2160), filename: `${base}_4k.png` };
      case 'glb':
        return { blob: await this.exportGlb(name), filename: `${base}.glb` };
    }
    throw new Error(`Export inconnu : ${id}`);
  }
}
