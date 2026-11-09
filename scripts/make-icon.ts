/**
 * Icône de l'application (installeur, fenêtre, barre des tâches, favicon) : `npx tsx scripts/make-icon.ts`.
 * Le dessin (SVG) est rendu par le navigateur à chaque taille, puis assemblé en `build/icon.ico`
 * (images PNG dans le conteneur ICO, accepté par Windows depuis Vista), et en `build/icon.png` (512 px, Linux).
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// Même dessin que l'onglet du navigateur (`public/icon.svg`), rendu à la taille demandée.
const source = readFileSync('public/icon.svg', 'utf8');
const svg = (size: number) => source.replace('<svg ', `<svg width="${size}" height="${size}" `);

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
const images: Buffer[] = [];
for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`);
  images.push(await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
}
// Linux (paquets .deb et AppImage, fenêtre) : une image PNG, au moins 256 px.
await page.setViewportSize({ width: 512, height: 512 });
await page.setContent(`<html><body style="margin:0;background:transparent">${svg(512)}</body></html>`);
const png512 = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 512, height: 512 } });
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
writeFileSync('build/icon.png', png512);
console.log(`build/icon.ico : ${SIZES.join(', ')} px ; build/icon.png : 512 px`);
