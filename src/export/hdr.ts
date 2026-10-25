// Écriture de fichiers Radiance HDR (.hdr, RGBE) à lignes non compressées,
// lus par Blender, Unreal, Photoshop, etc.

export class HdrWriter {
  readonly bytes: Uint8Array;
  private headerLength: number;

  constructor(readonly width: number, readonly height: number) {
    const header = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\nSOFTWARE=AstraViewer\n\n-Y ${height} +X ${width}\n`);
    this.headerLength = header.length;
    this.bytes = new Uint8Array(header.length + width * height * 4);
    this.bytes.set(header);
  }

  /**
   * Écrit des lignes à partir de pixels RGBA flottants.
   * `top` est l'index de la première ligne écrite, comptée depuis le haut de l'image.
   * `bottomUp` : les lignes de `rgba` vont du bas vers le haut (relecture WebGL).
   */
  writeRows(top: number, rows: number, rgba: Float32Array, bottomUp = false) {
    const w = this.width;
    for (let r = 0; r < rows; r++) {
      const src = (bottomUp ? rows - 1 - r : r) * w * 4;
      let dst = this.headerLength + (top + r) * w * 4;
      for (let x = 0; x < w; x++, dst += 4) encodeRgbe(rgba[src + x * 4], rgba[src + x * 4 + 1], rgba[src + x * 4 + 2], this.bytes, dst);
    }
  }
}

export function encodeRgbe(r: number, g: number, b: number, out: Uint8Array, offset: number) {
  r = r > 0 ? r : 0;
  g = g > 0 ? g : 0;
  b = b > 0 ? b : 0;
  const max = Math.max(r, g, b);
  if (max < 1e-32) {
    out[offset] = out[offset + 1] = out[offset + 2] = out[offset + 3] = 0;
    return;
  }
  // max = m * 2^e avec m dans [0.5, 1[
  const e = Math.floor(Math.log2(max)) + 1;
  const scale = 256 / 2 ** e;
  out[offset] = Math.min(255, Math.floor(r * scale));
  out[offset + 1] = Math.min(255, Math.floor(g * scale));
  out[offset + 2] = Math.min(255, Math.floor(b * scale));
  out[offset + 3] = e + 128;
}

/** Décodage d'un pixel RGBE (pour les tests). */
export function decodeRgbe(bytes: ArrayLike<number>, offset: number): [number, number, number] {
  const e = bytes[offset + 3];
  if (e === 0) return [0, 0, 0];
  const f = 2 ** (e - 128 - 8);
  return [(bytes[offset] + 0.5) * f, (bytes[offset + 1] + 0.5) * f, (bytes[offset + 2] + 0.5) * f];
}
