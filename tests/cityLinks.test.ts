import { describe, expect, it } from 'vitest';
import { cityLinks, LINK_ANGLE, POLAR_LIMIT, type Dir } from '../shared/cityLinks';
import { random } from '../shared/moons';

function sites(seed: number, n = 96): Dir[] {
  const rand = random(seed);
  return Array.from({ length: n }, () => {
    const z = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    return { x: r * Math.cos(a), y: z, z: r * Math.sin(a) };
  });
}

describe('liaisons des villes flottantes', () => {
  const s = sites(3);
  const links = cityLinks(s, 42);
  const dot = (a: Dir, b: Dir) => a.x * b.x + a.y * b.y + a.z * b.z;

  it('relie seulement à des villes plus anciennes, voisines et hors des pôles', () => {
    links.forEach((pair, i) => pair.forEach((j) => {
      if (j < 0) return;
      expect(j).toBeLessThan(i);
      expect(Math.abs(s[j].y)).toBeLessThanOrEqual(POLAR_LIMIT);
      expect(Math.abs(s[i].y)).toBeLessThanOrEqual(POLAR_LIMIT);
      expect(dot(s[i], s[j])).toBeGreaterThan(Math.cos(LINK_ANGLE));
    }));
  });

  it('ne relie pas toutes les villes, mais en relie une partie', () => {
    const linked = links.filter(([a, b]) => a >= 0 || b >= 0).length;
    expect(linked).toBeGreaterThan(10);
    expect(linked).toBeLessThan(s.length);
  });

  it('même graine, mêmes liaisons', () => {
    expect(cityLinks(s, 42)).toEqual(links);
    expect(cityLinks(s, 43)).not.toEqual(links);
  });
});
