import * as THREE from 'three';
import type { StarParams } from '../../../shared/star.ts';
import { companionRadius, systemExtent, systemPositions, type Companion } from '../../../shared/companions.ts';
import { StarObject } from './StarObject.ts';
import { BlackholeObject } from '../blackhole/BlackholeObject.ts';
import type { Viewer } from '../viewer.ts';
import type { DisplayProfile } from '../quality.ts';

type Member =
  | { kind: 'star'; object: StarObject; key: string }
  | { kind: 'blackhole'; object: BlackholeObject; key: string };

/**
 * Système d'une étoile : l'étoile principale (rayon 1) et ses compagnons (étoiles ou trous noirs)
 * en orbite autour du centre de masse, placé à l'origine du groupe.
 *
 * Un trou noir redessine tout le fond depuis une sphère qui suit la caméra : il doit rester dans un
 * repère non transformé. Les trous noirs compagnons vont donc dans `overlay`, que le propriétaire
 * ajoute à la racine de la scène (ou d'un groupe qui n'est ni déplacé ni agrandi) ; seul leur `frame`
 * suit le système.
 */
export class StarSystem extends THREE.Group {
  readonly main: StarObject;
  readonly overlay = new THREE.Group();
  private members: Member[] = [];
  private time = 0;
  /** Orbites figées (vues composées : le cadrage ne doit pas bouger). */
  frozen = false;
  params!: StarParams;

  constructor(private viewer: Viewer, private quality: () => DisplayProfile) {
    super();
    this.main = new StarObject(viewer.renderer);
    this.add(this.main);
  }

  update(p: StarParams) {
    this.params = p;
    this.main.update(p);
    // Un compagnon n'est reconstruit que si son type change ; sa fiche est mise à jour sinon.
    const list = p.companions;
    while (this.members.length > list.length) this.disposeMember(this.members.pop()!);
    list.forEach((c, i) => {
      const key = c.kind;
      let m = this.members[i];
      if (m && m.key !== key) {
        this.disposeMember(m);
        m = undefined as unknown as Member;
      }
      if (!m) {
        m = this.createMember(c);
        this.members[i] = m;
      }
      if (m.kind === 'star' && c.kind === 'star') m.object.update(c.params);
      else if (m.kind === 'blackhole' && c.kind === 'blackhole') m.object.update(c.params);
    });
    this.place();
  }

  private createMember(c: Companion): Member {
    if (c.kind === 'star') {
      const object = new StarObject(this.viewer.renderer);
      this.add(object);
      return { kind: 'star', object, key: 'star' };
    }
    const q = this.quality();
    const object = new BlackholeObject(q.blackholeCube, q.blackholeSteps, q.blackholeReliefLite);
    // Les étoiles du système qui passent derrière lui sont cachées et déformées par la lentille.
    object.lensTargets = () => [this.main, ...this.starCompanions.map((c) => c.object)];
    this.overlay.add(object);
    this.prepareBlackhole(object);
    return { kind: 'blackhole', object, key: 'blackhole' };
  }

  /** Ciel d'un trou noir : fond diffus calculé dans chaque rayon en qualité haute, sinon capturé. */
  private prepareBlackhole(bh: BlackholeObject) {
    const q = this.quality();
    bh.useSky(this.viewer.sky.sharedUniforms, q.skyLive);
    if (!q.skyLive) bh.captureSky(this.viewer.renderer, this.viewer.scene, this.viewer.sky);
  }

  /** Le fond a changé (ou la qualité) : nouvelle capture pour les trous noirs. */
  refreshSky() {
    for (const m of this.members) if (m.kind === 'blackhole') this.prepareBlackhole(m.object);
  }

  setQuality(q: DisplayProfile) {
    for (const m of this.members) if (m.kind === 'blackhole') m.object.setQuality(q.blackholeCube, q.blackholeSteps, q.blackholeReliefLite);
    this.refreshSky();
  }

  get hasBlackhole() {
    return this.members.some((m) => m.kind === 'blackhole');
  }

  /** Étoiles compagnes, dans l'ordre de la liste (index du compagnon et objet). */
  get starCompanions(): { index: number; object: StarObject }[] {
    return this.members.flatMap((m, index) => (m.kind === 'star' ? [{ index, object: m.object }] : []));
  }

  /** Rayon englobant du système (unités du groupe), couronnes comprises. */
  get extent(): number {
    if (!this.params) return this.main.extent;
    return Math.max(this.main.extent, systemExtent(this.params, this.params.companions) * 1.05);
  }

  /** Place les astres à l'instant courant de leurs orbites. */
  private place() {
    const p = this.params;
    if (!p) return;
    const pos = systemPositions(p, p.companions, this.frozen ? 0 : this.time);
    this.main.position.set(...pos.main);
    this.updateMatrixWorld();
    this.members.forEach((m, i) => {
      const c = p.companions[i];
      const r = companionRadius(c, p);
      const at = new THREE.Vector3(...pos.companions[i]);
      if (m.kind === 'star') {
        m.object.position.copy(at);
        m.object.scale.setScalar(r);
      } else if (c.kind === 'blackhole') {
        // Le disque (rayon extérieur en rayons de Schwarzschild) prend le rayon voulu, dans le monde.
        const world = this.localToWorld(at);
        const scale = this.getWorldScale(new THREE.Vector3()).x;
        m.object.frame.position.copy(world);
        m.object.frame.scale.setScalar((r * scale) / c.params.disk.outer);
      }
    });
  }

  tick(dt: number, camera: THREE.Camera) {
    if (!this.params) return;
    this.time += dt;
    this.place();
    this.main.tick(dt);
    for (const m of this.members) {
      if (m.kind === 'star') m.object.tick(dt);
      else m.object.tick(dt, camera);
    }
  }

  /** Compagnon sous un rayon (index), le plus proche ; -1 si aucun. Les astres cachés par l'étoile ne comptent pas. */
  pick(ray: THREE.Ray): number {
    const p = this.params;
    if (!p) return -1;
    const hit = (center: THREE.Vector3, radius: number) => ray.intersectSphere(new THREE.Sphere(center, radius), new THREE.Vector3());
    const worldOf = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    const scale = this.getWorldScale(new THREE.Vector3()).x;
    const mainHit = hit(worldOf(this.main), scale);
    const mainDist = mainHit ? mainHit.distanceTo(ray.origin) : Infinity;
    let best = -1;
    let bestDist = Infinity;
    this.members.forEach((m, i) => {
      const r = companionRadius(p.companions[i], p) * scale;
      const center = m.kind === 'star' ? worldOf(m.object) : m.object.frame.position.clone();
      // Trou noir : on vise le disque (un peu plus petit que son rayon extérieur).
      const point = hit(center, m.kind === 'star' ? r : r * 0.7);
      if (!point) return;
      const d = point.distanceTo(ray.origin);
      if (d < bestDist && d < mainDist) {
        best = i;
        bestDist = d;
      }
    });
    return best;
  }

  private disposeMember(m: Member) {
    if (m.kind === 'star') {
      this.remove(m.object);
      disposeStar(m.object);
    } else {
      this.overlay.remove(m.object);
      m.object.dispose();
    }
  }

  dispose() {
    for (const m of this.members) this.disposeMember(m);
    this.members = [];
    disposeStar(this.main);
  }
}

function disposeStar(star: StarObject) {
  star.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}
