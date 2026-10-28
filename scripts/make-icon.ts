/**
 * Icône de l'application (exécutable, zone de notification) : `npx tsx scripts/make-icon.ts`.
 * Le dessin (SVG) est rendu par le navigateur à chaque taille, puis assemblé en `build/icon.ico`
 * (images PNG dans le conteneur ICO, accepté par Windows depuis Vista).
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// Planète bleue éclairée de côté, anneau incliné qui passe devant (moitié basse) et derrière.
const svg = (size: number) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <defs>
    <radialGradient id="sphere" cx="0.36" cy="0.32" r="0.75">
      <stop offset="0" stop-color="#cfe0ff"/>
      <stop offset="0.35" stop-color="#6fa3ff"/>
      <stop offset="0.8" stop-color="#2a4fae"/>
      <stop offset="1" stop-color="#14245a"/>
    </radialGradient>
    <clipPath id="front"><rect x="0" y="32" width="64" height="32"/></clipPath>
  </defs>
  <g transform="rotate(-22 32 32)">
    <ellipse cx="32" cy="32" rx="29" ry="8.5" fill="none" stroke="#c9d9ff" stroke-width="3.2" opacity="0.85"/>
  </g>
  <circle cx="32" cy="32" r="18.5" fill="url(#sphere)"/>
  <g transform="rotate(-22 32 32)" clip-path="url(#front)">
    <ellipse cx="32" cy="32" rx="29" ry="8.5" fill="none" stroke="#e6eeff" stroke-width="3.2"/>
  </g>
</svg>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
const images: Buffer[] = [];
for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`);
  images.push(await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
}
await browser.close();

// Conteneur ICO : en-tête, une entrée de 16 octets par image, puis les PNG.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(SIZES.length, 4);
const entries: Buffer[] = [];
let offset = 6 + 16 * SIZES.length;
SIZES.forEach((size, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(size >= 256 ? 0 : size, 0);
  e.writeUInt8(size >= 256 ? 0 : size, 1);
  e.writeUInt16LE(1, 4); // plans
  e.writeUInt16LE(32, 6); // bits par pixel
  e.writeUInt32LE(images[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += images[i].length;
  entries.push(e);
});
mkdirSync('build', { recursive: true });
writeFileSync('build/icon.ico', Buffer.concat([header, ...entries, ...images]));
writeFileSync('build/icon-256.png', images[images.length - 1]);
console.log(`build/icon.ico : ${SIZES.join(', ')} px`);
