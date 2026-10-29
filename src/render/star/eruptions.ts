import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { random } from '../../../shared/moons.ts';
import type { EruptionLoop } from '../../../shared/star.ts';
import noiseSrc from '../glsl/noise.glsl?raw';

/** Brins de plasma par arc : un faisceau torsadé de tubes fins, dans une gaine lumineuse diffuse. */
const STRANDS = 7;

/** Nombre maximal de pieds d'arcs envoyés à la photosphère (deux par arc, 12 arcs au plus). */
export const MAX_FEET = 24;

/** Trajet d'un arc : du pied `a` au pied `b`, en s'élevant au-dessus de la surface. */
class LoopCurve extends THREE.Curve<THREE.Vector3> {
  private mid: THREE.Vector3;
  private toward: THREE.Vector3;
  /** Perpendiculaire au plan vertical de l'arc (vers laquelle il penche). */
  private side: THREE.Vector3;
  private half: number;

  /** `offset` : écart polaire du brin dans le faisceau (rayon, angle) ; `twist` : tours de torsion. */
  /** `wobble` : ondulations de l'arc (amplitude, fréquence, phase), communes aux brins d'un faisceau. */
  constructor(
    private loop: EruptionLoop,
    private height: number,
    private offset: THREE.Vector2,
    private twist: number,
    private wobble: number[],
  ) {
    super();
    const a = new THREE.Vector3(...loop.a);
    const b = new THREE.Vector3(...loop.b);
    this.mid = a.clone().add(b).normalize();
    this.half = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) / 2;
    this.toward = b.clone().addScaledVector(this.mid, -b.dot(this.mid)).normalize();
    this.side = new THREE.Vector3().crossVectors(this.toward, this.mid).normalize();
  }

  override getPoint(s: number, target = new THREE.Vector3()) {
    const theta = (2 * s - 1) * this.half;
    const base = this.mid.clone().multiplyScalar(Math.cos(theta)).addScaledVector(this.toward, Math.sin(theta));
    // Arc un peu pointu au sommet, comme les boucles magnétiques ; pieds légèrement sous la surface.
    const h = this.height * Math.pow(Math.sin(Math.PI * s), 0.85);
    // Écart du brin dans le faisceau (torsadé), plus large au sommet.
    const r = this.offset.x * (0.5 + Math.sin(Math.PI * s));
    const phi = this.offset.y + this.twist * Math.PI * 2 * s;
    // Ondulations : l'arc n'est jamais une courbe parfaite (nulles aux pieds).
    const [a1, f1, p1, a2, f2, p2] = this.wobble;
    const env = Math.sin(Math.PI * s) * this.height;
    const across = env * a1 * Math.sin(f1 * s + p1);
    const up = env * a2 * Math.sin(f2 * s + p2);
    return target
      .copy(base)
      .multiplyScalar(0.985 + h * Math.cos(this.loop.lean) + r * Math.sin(phi) * 0.5 + up)
      .addScaledVector(this.side, h * Math.sin(this.loop.lean) + r * Math.cos(phi) + across);
  }
}

/**
 * Géométrie de tous les arcs : pour chacun, des brins fins (`aGlow` = 0) et une gaine large et
 * diffuse (`aGlow` = 1) ; la phase de l'arc en attribut (`aPhase`).
 */
export function eruptionGeometry(loops: EruptionLoop[], thickness: number, seed: number): THREE.BufferGeometry | null {
  if (!loops.length) return null;
  const rand = random(seed * 613 + 7);
  const parts: THREE.BufferGeometry[] = [];
  const add = (tube: THREE.TubeGeometry, phase: number, glow: number) => {
    const n = tube.getAttribute('position').count;
    tube.setAttribute('aPhase', new THREE.Float32BufferAttribute(new Float32Array(n).fill(phase), 1));
    tube.setAttribute('aGlow', new THREE.Float32BufferAttribute(new Float32Array(n).fill(glow), 1));
    parts.push(tube);
  };
  for (const loop of loops) {
    const width = 0.03 * thickness * (0.6 + loop.height);
    const twist = (rand() - 0.5) * 1.5;
    const wobble = [0.25 * rand(), 4 + 6 * rand(), 6.28 * rand(), 0.15 * rand(), 3 + 5 * rand(), 6.28 * rand()];
    for (let j = 0; j < STRANDS; j++) {
      // Brins écartés de façon irrégulière, chacun avec ses petites ondulations en plus de celles de l'arc.
      const offset = new THREE.Vector2(width * (0.2 + 0.8 * Math.sqrt(rand())), rand() * Math.PI * 2);
      const own = wobble.map((w, k) => (k % 3 === 0 ? w + 0.06 * rand() : w + (rand() - 0.5) * 2));
      const curve = new LoopCurve(loop, loop.height * (0.9 + 0.2 * rand()), offset, twist, own);
      add(new THREE.TubeGeometry(curve, 80, 0.009 * thickness * (0.6 + 0.8 * rand()), 5, false), loop.phase + j * 0.137, 0);
    }
    const sheath = new LoopCurve(loop, loop.height, new THREE.Vector2(0, 0), 0, wobble);
    add(new THREE.TubeGeometry(sheath, 80, width * 2 + 0.015 * thickness, 10, false), loop.phase, 1);
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

const VERTEX = /* glsl */ `
attribute float aPhase, aGlow;
varying vec2 vUv;
varying float vPhase, vGlow;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vPhase = aPhase;
  vGlow = aGlow;
  vNormalV = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
${noiseSrc}
varying vec2 vUv;
varying float vPhase, vGlow;
varying vec3 vNormalV;
varying vec3 vViewPos;
uniform float uTime, uBrightness, uEruptIntensity;
uniform vec3 uEruptColor;
void main() {
  // Avec l'anticrénelage (MSAA), un pixel du bord d'un triangle très fin est calculé hors du triangle :
  // les valeurs interpolées y sont extrapolées, parfois très loin. s hors de [0, 1] faisait exploser
  // exp(-min(s, 1 - s)) (jusqu'à 1e21) : flash étalé par le bloom (signalé par Hugo). On borne tout.
  float s = clamp(vUv.x, 0.0, 1.0);
  float glow = clamp(vGlow, 0.0, 1.0);
  // Tube vu de face au centre : cœur lumineux, bords transparents.
  vec3 nrm = length(vNormalV) > 1e-6 ? normalize(vNormalV) : vec3(0.0, 0.0, 1.0);
  float f = min(abs(dot(nrm, normalize(-vViewPos))), 1.0);
  // Plasma qui s'écoule le long de l'arc, par paquets ; chaque arc palpite à son rythme.
  float n = snoise(vec3(s * 9.0 - uTime * 0.45, vPhase * 37.0, 0.0)) * 0.6
          + snoise(vec3(s * 31.0 - uTime * 0.9, vPhase * 11.0, 3.0)) * 0.4;
  float flow = smoothstep(-0.45, 0.7, n);
  float pulse = 0.75 + 0.25 * sin(uTime * 0.6 + vPhase * 6.2832);
  // Plus chaud (plus clair) près des pieds, plus rouge au sommet.
  float foot = exp(-min(s, 1.0 - s) * 14.0);
  vec3 col = mix(uEruptColor, mix(uEruptColor, vec3(1.0, 0.92, 0.75), 0.6), foot);
  float strand = f * f * (0.25 + flow) * (1.0 + 1.2 * foot) * 1.4;
  float sheath = pow(f, 2.0) * 0.3 * (0.5 + 0.6 * flow);
  float I = mix(strand, sheath, glow) * pulse * uEruptIntensity * uBrightness;
  gl_FragColor = vec4(col * I, 1.0);
}
`;

/** Matériau des arcs : émissif, additif, caché par la photosphère (test de profondeur). */
export function eruptionMaterial(uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

/** Clé des réglages qui changent la géométrie des arcs (les autres ne touchent que les uniformes). */
export function eruptionKey(seed: number, e: { count: number; height: number; span: number; thickness: number }) {
  return [seed, e.count, e.height, e.span, e.thickness].join('|');
}
