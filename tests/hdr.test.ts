import { describe, expect, it } from 'vitest';
import { decodeRgbe, encodeRgbe, HdrWriter } from '../src/export/hdr.ts';

describe('encodage HDR (RGBE)', () => {
  it('aller-retour fidèle à ~1 % près sur une large plage', () => {
    const out = new Uint8Array(4);
    for (const v of [0.001, 0.02, 0.5, 1, 3.7, 150, 20000]) {
      encodeRgbe(v, v * 0.5, v * 0.25, out, 0);
      const [r, g, b] = decodeRgbe(out, 0);
      expect(Math.abs(r - v) / v).toBeLessThan(0.01);
      expect(Math.abs(g - v * 0.5) / (v * 0.5)).toBeLessThan(0.02);
      expect(Math.abs(b - v * 0.25) / (v * 0.25)).toBeLessThan(0.04);
    }
  });

  it('noir, valeurs négatives et NaN donnent un pixel nul', () => {
    const out = new Uint8Array(4).fill(9);
    encodeRgbe(0, -1, NaN, out, 0);
    expect([...out]).toEqual([0, 0, 0, 0]);
  });

  it('écrit un en-tête Radiance et place les lignes de haut en bas', () => {
    const w = new HdrWriter(2, 2);
    const header = new TextDecoder().decode(w.bytes.slice(0, w.bytes.length - 16));
    expect(header).toMatch(/^#\?RADIANCE\nFORMAT=32-bit_rle_rgbe\n[\s\S]*\n\n-Y 2 \+X 2\n/);
    // Lignes fournies du bas vers le haut (comme une relecture WebGL) : bas = 1, haut = 4.
    w.writeRows(0, 2, new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 4, 4, 4, 1, 4, 4, 4, 1]), true);
    const start = w.bytes.length - 16;
    expect(decodeRgbe(w.bytes, start)[0]).toBeCloseTo(4, 1);
    expect(decodeRgbe(w.bytes, start + 8)[0]).toBeCloseTo(1, 1);
  });
});
