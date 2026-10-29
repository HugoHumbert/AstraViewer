import * as THREE from 'three';
import { VIEW_LIMITS } from '../../../shared/view.ts';

/** Format de composition des vues : le cadrage est pensé en 16:9 (exports 1080p et 4K). */
export const VIEW_ASPECT = 16 / 9;

/**
 * Place un objet de rayon `radius` pour que, vu d'une caméra à l'origine regardant vers -z,
 * son centre tombe en (x, y) de l'image (-1 à 1) et que son diamètre couvre `size` fois la
 * hauteur de l'image.
 */
export function placeOnScreen(x: number, y: number, size: number, radius: number, fovDeg: number, aspect = VIEW_ASPECT): THREE.Vector3 {
  const halfFov = THREE.MathUtils.degToRad(fovDeg) / 2;
  const t = Math.tan(halfFov);
  // Rayon apparent : `size` × la demi-hauteur de l'image, exprimé en angle.
  const angularRadius = Math.atan(size * t);
  // Distance au centre pour que la sphère sous-tende ce rayon apparent (sin, pas tan : vraie sphère).
  const distance = Math.max(radius / Math.sin(Math.min(angularRadius, 1.4)), radius * 1.05);
  const dir = new THREE.Vector3(x * t * aspect, y * t, -1).normalize();
  return dir.multiplyScalar(distance);
}

/** Inverse de `placeOnScreen` : position à l'écran et taille apparente d'une sphère. */
export function projectSphere(center: THREE.Vector3, radius: number, fovDeg: number, aspect = VIEW_ASPECT) {
  const t = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const d = center.length();
  return {
    x: center.x / -center.z / (t * aspect),
    y: center.y / -center.z / t,
    size: Math.tan(Math.asin(Math.min(1, radius / d))) / t,
  };
}

/** Direction de la lumière (vers la source) depuis l'azimut et la hauteur, dans le repère de la caméra. */
export function lightDirection(azimuthDeg: number, elevationDeg: number): THREE.Vector3 {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  // 0° : depuis la caméra (+z) ; 90° : depuis la droite (+x) ; 180° : depuis l'arrière-plan (-z).
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
}

/**
 * Place dans le cadre (bornée comme une fiche de vue) d'un objet de rayon `radius` centré en `center`,
 * pour le déplacement à la souris ; null s'il passe derrière la caméra du cadrage.
 */
export function placementOf(center: THREE.Vector3, radius: number, fovDeg: number, aspect = VIEW_ASPECT) {
  if (center.z > -radius * 0.5) return null;
  const s = projectSphere(center, radius, fovDeg, aspect);
  const clamp = THREE.MathUtils.clamp;
  return {
    x: clamp(s.x, -VIEW_LIMITS.x, VIEW_LIMITS.x),
    y: clamp(s.y, -VIEW_LIMITS.y, VIEW_LIMITS.y),
    size: clamp(s.size, VIEW_LIMITS.sizeMin, VIEW_LIMITS.sizeMax),
  };
}
