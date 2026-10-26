import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { asteroidsSpec, type AsteroidsParams } from '../../shared/asteroids.ts';
import type { Params } from '../../shared/spec.ts';
import { AsteroidField } from '../render/asteroids/AsteroidField.ts';
import { fileName } from '../export/planet.ts';
import { editorTexts, type Editor, type EditorContext, type ExportOption } from './types.ts';
import { t } from '../i18n/index.ts';

/** Décor d'astéroïdes : la caméra est dedans et s'y déplace librement. */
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
  private fog = new THREE.FogExp2(0x000000, 0);
  private params: AsteroidsParams | null = null;
  private shape: string | null = null;

  constructor(private ctx: EditorContext) {
    this.field.visible = false;
    ctx.viewer.scene.add(this.field);
    this.fill.visible = false;
    ctx.viewer.scene.add(this.fill);
    ctx.viewer.onTick((dt) => {
      if (!this.field.visible) return;
      this.field.tick(dt, ctx.viewer.camera.position);
      this.fill.position.copy(ctx.viewer.sunDir).multiplyScalar(-20);
    });
  }

  activate() {
    const v = this.ctx.viewer;
    v.setCameraMode('fly');
    v.sky.update(this.ctx.background(), this.ctx.quality().skyPanorama);
    // Les rochers sont espacés dans un grand volume : les ombres portées n'apporteraient rien.
    v.sun.castShadow = false;
    v.scene.fog = this.fog;
    this.field.visible = true;
    this.fill.visible = true;
  }

  deactivate() {
    const v = this.ctx.viewer;
    v.sun.castShadow = true;
    if (v.scene.fog === this.fog) v.scene.fog = null;
    this.field.visible = false;
    this.fill.visible = false;
  }

  update(params: Params, draft: boolean) {
    this.params = params as unknown as AsteroidsParams;
    const p = this.params;
    const q = this.ctx.quality();
    const [big, mid, small] = q.asteroidDetail;
    // Pendant un glissement de curseur : formes simplifiées, reconstruites en détail ensuite.
    this.field.build(p, { maxRocks: q.asteroidMax, detail: draft ? [mid, small, 1] : [big, mid, small], display: true });

    // Brume de poussière : les rochers lointains se fondent avant la limite visible.
    const reach = this.field.block.reach;
    this.fog.color.setStyle(p.dust.color, THREE.SRGBColorSpace).multiplyScalar(0.05 * p.dust.brightness);
    this.fog.density = (p.dust.haze * 1.9) / reach;
    // Vitesse de vol : quelques espacements par seconde.
    this.ctx.viewer.setFlySpeed(p.space.spacing * 1.5);
    // Nouvelle disposition : on repart du centre du décor.
    if (p.shape !== this.shape) {
      this.shape = p.shape;
      this.ctx.viewer.resetFly();
    }
  }

  /**
   * GLB : un bloc du décor, avec tous ses rochers (même ceux masqués à l'écran) en instances
   * (EXT_mesh_gpu_instancing). Champ et ceinture se reconstituent en répétant le bloc.
   */
  private async exportGlb(name: string): Promise<Blob> {
    const p = this.params!;
    const full = new AsteroidField();
    full.name = name;
    // La poussière est un effet d'affichage : ses réglages partent dans les extras.
    full.build(p, { maxRocks: Infinity, detail: [5, 4, 2], dust: false });
    const b = full.block;
    full.userData = {
      astraviewer: {
        type: 'asteroids',
        name,
        params: p,
        tile: p.shape === 'cluster' ? null : { size: b.size.toArray(), repeatAxes: b.wrap.toArray() },
        dust: p.dust.amount > 0 ? { amount: p.dust.amount, haze: p.dust.haze, color: p.dust.color } : null,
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
