import { describe, expect, it } from 'vitest';
import { sanitize } from '../shared/spec.ts';
import { eachPart, stationLayout, stationSpec, type StationNode, type StationParams } from '../shared/station.ts';
import { random } from '../shared/moons.ts';
import { randomize } from '../shared/randomize.ts';

const SHAPES = ['wheel', 'modular', 'cylinder', 'spire', 'sphere'] as const;
const station = (patch: Record<string, unknown> = {}) => sanitize(stationSpec, { ...sanitize(stationSpec, {}), ...patch }) as unknown as StationParams;
const withGroup = <K extends keyof StationParams>(p: StationParams, key: K, v: Partial<StationParams[K]>) => ({ ...p, [key]: { ...(p[key] as object), ...v } }) as StationParams;

function parts(p: StationParams) {
  const out: StationNode[] = [];
  eachPart(stationLayout(p), (n) => out.push(n));
  return out;
}
const count = (p: StationParams, fn: (n: StationNode) => boolean) => parts(p).filter(fn).length;
function spinning(n: StationNode): boolean {
  return !!n.spin || (n.children ?? []).some(spinning);
}

describe('station spatiale', () => {
  it('fiche par défaut valide et tirages aléatoires dans les bornes', () => {
    const p = station();
    expect(p.shape).toBe('wheel');
    for (let i = 0; i < 20; i++) {
      const r = sanitize(stationSpec, randomize(stationSpec, random(i + 1))) as unknown as StationParams;
      expect(r.structure.rings).toBeGreaterThanOrEqual(1);
      expect(r.structure.rings).toBeLessThanOrEqual(4);
      expect(parts(r).length).toBeGreaterThan(10);
    }
  });

  it('même fiche, même station ; autre graine, autre agencement', () => {
    const p = station({ complexity: 0.7 });
    expect(JSON.stringify(stationLayout(p))).toBe(JSON.stringify(stationLayout(p)));
    expect(JSON.stringify(stationLayout({ ...p, seed: p.seed + 1 }))).not.toBe(JSON.stringify(stationLayout(p)));
  });

  it('chaque forme : des pièces aux tailles et positions finies, dans un volume raisonnable', () => {
    for (const shape of SHAPES) {
      for (const complexity of [0, 1]) {
        const list = parts(station({ shape, complexity }));
        expect(list.length).toBeGreaterThan(10);
        for (const n of list) {
          for (const v of [...(n.size ?? []), ...(n.pos ?? []), ...(n.rot ?? []), ...(n.dir ?? [])]) expect(Number.isFinite(v)).toBe(true);
          expect(n.size!.slice(0, 3).every((v) => v >= 0)).toBe(true);
          expect(Math.hypot(...(n.pos ?? [0, 0, 0]))).toBeLessThan(3);
        }
      }
    }
  });

  it('la complexité ajoute des pièces', () => {
    for (const shape of SHAPES) expect(parts(station({ shape, complexity: 1 })).length).toBeGreaterThan(parts(station({ shape, complexity: 0 })).length);
  });

  it('les modules suivent les réglages : panneaux, radiateurs, hangar, bandes, feux', () => {
    for (const shape of SHAPES) {
      const p = station({ shape });
      expect(count(withGroup(p, 'modules', { solar: 0 }), (n) => n.mat === 'solar')).toBe(0);
      expect(count(withGroup(p, 'modules', { solar: 1 }), (n) => n.mat === 'solar')).toBeGreaterThan(0);
      expect(count(withGroup(p, 'modules', { radiators: 0 }), (n) => n.mat === 'radiator' && n.geo === 'box')).toBe(0);
      expect(count(withGroup(p, 'modules', { radiators: 1 }), (n) => n.mat === 'radiator')).toBeGreaterThan(0);
      expect(count(withGroup(withGroup(p, 'lights', { glow: 0 }), 'modules', { hangar: false }), (n) => n.mat === 'glow' && !n.beacon)).toBe(0);
      expect(count(withGroup(p, 'modules', { hangar: true }), (n) => n.mat === 'glow' && n.geo === 'box')).toBeGreaterThan(0);
      expect(count(withGroup(withGroup(p, 'lights', { glow: 0.5 }), 'modules', { hangar: false }), (n) => n.mat === 'glow' && !n.beacon)).toBeGreaterThan(0);
      expect(count(withGroup(p, 'lights', { beacons: false }), (n) => !!n.beacon)).toBe(0);
      expect(count(withGroup(p, 'lights', { beacons: true }), (n) => !!n.beacon)).toBeGreaterThan(0);
    }
  });

  it('plus de ports d’amarrage demandés, plus de ports', () => {
    for (const shape of SHAPES) {
      const p = withGroup(station({ shape }), 'lights', { beacons: true });
      const docks = (n: number) => count(withGroup(p, 'modules', { docks: n }), (x) => x.beacon === 'white');
      expect(docks(4)).toBeGreaterThan(docks(0));
    }
  });

  it('les habitats tournent (roue, cylindre, sphère)', () => {
    for (const shape of ['wheel', 'cylinder', 'sphere'] as const) expect(spinning(stationLayout(station({ shape })))).toBe(true);
  });
});
