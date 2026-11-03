import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { PlanetParams } from '../../shared/planet.ts';
import type { PlanetObject } from '../render/planet/PlanetObject.ts';
import type { Layer } from '../render/planet/bake.ts';

export function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export const fileName = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_|_$/g, '') || 'objet';

/**
 * Exporte la planète en .glb avec des textures précalculées à la résolution demandée.
 * L'atmosphère n'est pas une géométrie : ses paramètres partent dans les extras glTF
 * pour être recréée dans Blender ou Unreal.
 */
export async function exportPlanetGlb(planet: PlanetObject, name: string, width: number, previewWidth: number): Promise<Blob> {
  const built = buildPlanetExport(planet, name, width);
  try {
    return await toGlb(built.root);
  } finally {
    built.dispose();
    // Retour aux textures d'aperçu.
    planet.update(planet.params, previewWidth);
  }
}

/** Écrit un groupe en .glb. */
export async function toGlb(root: THREE.Object3D): Promise<Blob> {
  const result = await new GLTFExporter().parseAsync(root, { binary: true });
  return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
}

/**
 * Groupe exportable d'une planète (textures précalculées à `width`). Laisse le précalculateur
 * à cette résolution : l'appelant restaure l'aperçu.
 */
export function buildPlanetExport(planet: PlanetObject, name: string, width: number): { root: THREE.Group; dispose: () => void } {
  const p: PlanetParams = planet.params;
  planet.baker.bake(p, width);
  // Le précalculateur est maintenant à la résolution de l'export : le prochain aperçu le refera.
  planet.forgetBake();
  const created: THREE.Texture[] = [];
  const tex = (layer: Layer, srgb: boolean) => {
    const t = new THREE.CanvasTexture(planet.baker.toCanvas(layer));
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.name = `${name}_${layer}`;
    created.push(t);
    return t;
  };

  const root = new THREE.Group();
  root.name = name;
  const tilt = new THREE.Group();
  tilt.name = 'axe';
  tilt.rotation.copy(planet.exportParts.tilt);
  root.add(tilt);

  const lava = p.kind === 'terrestrial' && p.lava.amount > 0;
  const surfaceMat = new THREE.MeshStandardMaterial({
    name: `${name}_surface`,
    map: tex('map', true),
    normalMap: tex('normal', false),
    normalScale: new THREE.Vector2(p.terrain.relief, p.terrain.relief),
    roughnessMap: tex('rough', false),
    roughness: 1,
    metalness: 0,
    emissiveMap: lava ? tex('emissive', true) : null,
    emissive: lava ? 0xffffff : 0x000000,
    emissiveIntensity: lava ? p.lava.intensity : 1,
  });
  const surface = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 128), surfaceMat);
  surface.name = 'surface';
  tilt.add(surface);

  if (p.kind === 'terrestrial' && p.clouds.coverage > 0 && p.clouds.opacity > 0) {
    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(1.006, 192, 96),
      new THREE.MeshStandardMaterial({ name: `${name}_nuages`, map: tex('clouds', true), transparent: true, roughness: 1, metalness: 0 }),
    );
    clouds.name = 'nuages';
    tilt.add(clouds);
  }
  // Voiles d'altitude : coque plus haute (les sommets des nuages épais ne sont qu'un effet d'affichage).
  if (p.kind === 'terrestrial' && p.clouds.cirrus > 0 && p.clouds.opacity > 0) {
    const cirrus = new THREE.Mesh(
      new THREE.SphereGeometry(1.013, 192, 96),
      new THREE.MeshStandardMaterial({ name: `${name}_voiles`, map: tex('cirrus', true), transparent: true, roughness: 1, metalness: 0 }),
    );
    cirrus.name = 'voiles_altitude';
    tilt.add(cirrus);
  }

  for (const ring of planet.exportParts.rings) {
    const r = ring.clone();
    tilt.add(r);
  }

  // Villes : coque émissive juste au-dessus du sol (le glTF ne sait pas les limiter à la nuit :
  // elle est séparée pour être masquée ou pilotée par la lumière dans Blender ou Unreal).
  if (p.cities.amount > 0) {
    const cityTex = tex('cities', true);
    // Couleur de base = couleur de jour des villes (déjà dans le sol) : la coque n'assombrit pas la
    // face éclairée ; seule son émission (à n'afficher que la nuit) ajoute la lumière.
    const dayCanvas = planet.baker.toCanvas('cities');
    const ctx = dayCanvas.getContext('2d')!;
    const img = ctx.getImageData(0, 0, dayCanvas.width, dayCanvas.height);
    const n = parseInt(p.cities.dayColor.slice(1), 16);
    for (let k = 0; k < img.data.length; k += 4) {
      img.data[k] = n >> 16;
      img.data[k + 1] = (n >> 8) & 255;
      img.data[k + 2] = n & 255;
      img.data[k + 3] = Math.round(img.data[k + 3] * p.cities.day);
    }
    ctx.putImageData(img, 0, 0);
    const baseTex = new THREE.CanvasTexture(dayCanvas);
    baseTex.colorSpace = THREE.SRGBColorSpace;
    created.push(baseTex);
    const lights = new THREE.Mesh(
      new THREE.SphereGeometry(1.0015, 256, 128),
      new THREE.MeshStandardMaterial({
        name: `${name}_lumieres_nuit`, map: baseTex, transparent: true,
        emissive: 0xffffff, emissiveMap: cityTex, emissiveIntensity: p.cities.intensity * 1.5, roughness: 1, metalness: 0,
      }),
    );
    lights.name = 'lumieres_nuit';
    tilt.add(lights);
  }

  root.userData = {
    astraviewer: {
      type: 'planet',
      name,
      params: p,
      atmosphere: p.atmosphere.enabled
        ? { color: p.atmosphere.color, density: p.atmosphere.density, heightRelative: p.atmosphere.thickness }
        : null,
      cityLights: p.cities.amount > 0 ? 'mesh lumieres_nuit : à n’afficher que sur la face de nuit' : null,
      unit: '1 unité = 1 rayon planétaire',
      moons: p.moons.length > 0 ? 'nœuds lune_N : distances rapprochées pour le cadrage (pas à l’échelle réelle)' : null,
      radiusKm: p.radiusKm,
    },
  };

  // Lunes : chacune exportée comme une petite planète, à sa place et à sa taille.
  const moons = planet.moonParts.map(({ object, radius }, i) => {
    const w = Math.min(width, Math.max(512, 2 ** Math.ceil(Math.log2(width * radius * 2))));
    const moon = buildPlanetExport(object, `${name}_lune_${i + 1}`, w);
    moon.root.name = `lune_${i + 1}`;
    moon.root.scale.setScalar(radius);
    moon.root.position.copy(object.position);
    moon.root.rotation.y = object.rotation.y;
    tilt.add(moon.root);
    return moon;
  });
  planet.forgetMoonBakes();

  return {
    root,
    dispose: () => {
      for (const m of moons) m.dispose();
      for (const t of created) t.dispose();
      // Les anneaux clonés partagent le matériau de l'aperçu : on ne libère que ce qui a été créé ici.
      for (const o of tilt.children) {
        if (o instanceof THREE.Mesh && !o.name.startsWith('anneaux')) {
          o.material.dispose();
          o.geometry.dispose();
        }
      }
    },
  };
}
