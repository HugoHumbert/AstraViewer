import * as THREE from 'three';
import { starColor, type StarObject } from '../render/star/StarObject.ts';
import type { StarSystem } from '../render/star/StarSystem.ts';

/**
 * Groupe exportable d'une étoile : sphère émissive (photosphère figée) et arcs d'éruption émissifs.
 * La couronne et les effets de lentille sont des effets de rendu : leurs paramètres partent dans les
 * extras glTF.
 */
export function buildStarExport(star: StarObject, name: string, width: number): { root: THREE.Group; dispose: () => void } {
  const p = star.params;
  const tex = new THREE.CanvasTexture(star.bakeSurface(width));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.name = `${name}_emission`;
  const mat = new THREE.MeshStandardMaterial({
    name: `${name}_photosphere`,
    color: 0x000000,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: star.emissionStrength,
    roughness: 1,
    metalness: 0,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), mat);
  mesh.name = 'photosphere';
  const root = new THREE.Group();
  root.name = name;
  root.add(mesh);
  let arcs: THREE.Mesh | null = null;
  if (star.eruptions.visible) {
    arcs = new THREE.Mesh(
      star.eruptions.geometry.clone().deleteAttribute('aPhase').deleteAttribute('aGlow'),
      new THREE.MeshStandardMaterial({
        name: `${name}_eruptions`,
        color: 0x000000,
        emissive: new THREE.Color(p.eruptions.color),
        emissiveIntensity: p.eruptions.intensity * p.look.brightness,
        roughness: 1,
        metalness: 0,
      }),
    );
    arcs.name = 'eruptions';
    root.add(arcs);
  }
  root.userData = {
    astraviewer: {
      type: 'star',
      name,
      params: p,
      lightColor: '#' + starColor(p).getHexString(THREE.SRGBColorSpace),
      unit: '1 unité = 1 rayon stellaire',
      radiusSolar: p.radiusSolar,
    },
  };
  return {
    root,
    dispose: () => {
      tex.dispose();
      mat.dispose();
      mesh.geometry.dispose();
      if (arcs) {
        arcs.geometry.dispose();
        (arcs.material as THREE.Material).dispose();
      }
    },
  };
}

/**
 * Système d'une étoile : l'étoile principale et ses étoiles compagnes (nœuds `compagnon_N`, à leur
 * place du moment). Un trou noir compagnon ne s'exporte pas (lancer de rayons), comme dans les vues.
 */
export function buildSystemExport(system: StarSystem, name: string, width: number): { root: THREE.Group; dispose: () => void } {
  const main = buildStarExport(system.main, name, width);
  // L'étoile principale tourne elle aussi autour du centre de masse (origine du système).
  for (const o of main.root.children) o.position.copy(system.main.position);
  const parts = [main];
  for (const { index, object } of system.starCompanions) {
    const c = system.params.companions[index];
    const built = buildStarExport(object, c.name, Math.max(512, width / 2));
    built.root.name = `compagnon_${index + 1}`;
    built.root.position.copy(object.position);
    built.root.scale.copy(object.scale);
    main.root.add(built.root);
    parts.push(built);
  }
  return { root: main.root, dispose: () => parts.forEach((p) => p.dispose()) };
}
