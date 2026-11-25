// Pinceau et gomme sur les planètes (src/app/paint.ts) : mode, coups, annulation, retouches d'une couche.
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, open } from './helpers';

/** Ouvre le mode peinture sur une couche (icône pinceau de son curseur, rubrique éventuellement repliée). */
const startPainting = (page: Page, layer: string) =>
  page.evaluate((l) => document.querySelectorAll<HTMLButtonElement>('.paint-start').forEach((b) => b.title.includes(l) && b.click()), layer);

const strokes = (page: Page) => page.evaluate(() => (window.astra.state.params.paint.strokes as { layer: string; erase: boolean }[]).map((s) => `${s.layer}${s.erase ? '-' : '+'}`));

async function center(page: Page) {
  const box = (await page.locator('#viewport').boundingBox())!;
  return { box, cx: box.x + box.width / 2, cy: box.y + box.height / 2 };
}

async function drag(page: Page, from: [number, number], to: [number, number], button: 'left' | 'right' = 'left') {
  await page.mouse.move(...from);
  await page.mouse.down({ button });
  await page.mouse.move(...to, { steps: 10 });
  await page.mouse.up({ button });
  await page.waitForTimeout(300);
}

test.beforeEach(async ({ page }) => {
  // Jamais d'écriture dans la bibliothèque de la machine.
  await page.route('**/api/library/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
});

test('pinceau : mode visible, peindre, gommer au clic droit, annuler, quitter', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.locator('.tabs button[data-tab="manual"]').click();
  // Trois curseurs peignables sur une planète tellurique.
  await expect(page.locator('.paint-start')).toHaveCount(3);
  await startPainting(page, 'villes');
  await expect(page.locator('#viewport')).toHaveClass(/painting/);
  await expect(page.locator('#paint-bar')).toBeVisible();
  await expect(page.locator('#paint-bar .paint-title')).toContainText('Villes');

  const { cx, cy } = await center(page);
  await drag(page, [cx - 60, cy], [cx + 60, cy]);
  expect(await strokes(page)).toEqual(['cities+']);
  // Ligne des retouches sous le curseur : part peinte.
  await expect(page.locator('.paint-info')).toHaveCount(1);
  await expect(page.locator('.paint-info span')).toContainText('+');

  await drag(page, [cx - 10, cy], [cx + 10, cy], 'right');
  expect(await strokes(page)).toEqual(['cities+', 'cities-']);
  // Un coup = une étape d'annulation.
  await page.keyboard.press('Control+z');
  await expect.poll(() => strokes(page)).toEqual(['cities+']);

  // Les boutons de la barre, posés sur la planète, se cliquent sans peindre dessous.
  await page.locator('#paint-bar .paint-tool').last().click();
  await expect(page.locator('#paint-bar .paint-tool').last()).toHaveClass(/active/);
  await page.locator('#paint-bar .paint-tool').first().click();
  expect(await strokes(page)).toEqual(['cities+']);

  // [ et ] : taille du pinceau (mémorisée).
  const size = () => page.evaluate(() => Number(localStorage.getItem('astra.paint.size')));
  await page.keyboard.press(']');
  const bigger = await size();
  await page.keyboard.press('[');
  expect(await size()).toBeLessThan(bigger);

  await page.keyboard.press('Escape');
  await expect(page.locator('#viewport')).not.toHaveClass(/painting/);
  await expect(page.locator('#paint-bar')).toBeHidden();
  expect(errors).toEqual([]);
});

test('pinceau : à côté de la planète, la caméra tourne au lieu de peindre', async ({ page }) => {
  await open(page);
  await page.locator('.tabs button[data-tab="manual"]').click();
  await startPainting(page, 'forêts');
  const { box } = await center(page);
  const camera = () => page.evaluate(() => window.astra.viewer.camera.position.toArray().map((v: number) => v.toFixed(3)).join());
  const before = await camera();
  await drag(page, [box.x + 20, box.y + box.height - 120], [box.x + 160, box.y + box.height - 60]);
  expect(await strokes(page)).toEqual([]);
  expect(await camera()).not.toBe(before);
});

test('pinceau : œil (retouches masquées sans les effacer), effacer, géante gazeuse sans pinceau', async ({ page }) => {
  await open(page);
  await page.locator('.tabs button[data-tab="manual"]').click();
  await startPainting(page, 'glace');
  const { cx, cy } = await center(page);
  await drag(page, [cx - 40, cy - 20], [cx + 40, cy + 20]);
  await page.keyboard.press('Escape');
  // Rubriques dépliées (la ligne des retouches est sous son curseur).
  await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>('.controls details').forEach((d) => (d.open = true)));
  const line = page.locator('.paint-info');
  await line.locator('button').first().click();
  await expect.poll(() => page.evaluate(() => window.astra.state.params.paint.hidden)).toEqual(['ice']);
  expect(await strokes(page)).toEqual(['ice+']);
  await expect(page.locator('.paint-info')).toHaveClass(/off/);
  // Effacer la couche (annulable).
  await page.locator('.paint-info button').last().click();
  await expect.poll(() => strokes(page)).toEqual([]);
  await expect(page.locator('.paint-info')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect.poll(() => strokes(page)).toEqual(['ice+']);

  // Géante gazeuse : pas de pinceau, et le mode s'arrête.
  await startPainting(page, 'villes');
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.kind = 'gas';
    window.astra.setParams(p);
  });
  await expect(page.locator('#viewport')).not.toHaveClass(/painting/);
  await expect(page.locator('.paint-start')).toHaveCount(0);
});

test('pinceau : le dé repart sans retouche, un autre onglet arrête le mode', async ({ page }) => {
  await open(page);
  await page.locator('.tabs button[data-tab="manual"]').click();
  await startPainting(page, 'villes');
  const { cx, cy } = await center(page);
  await drag(page, [cx - 30, cy], [cx + 30, cy]);
  await page.evaluate(() => window.astra.switchEditor('star'));
  await expect(page.locator('#viewport')).not.toHaveClass(/painting/);
  await page.evaluate(() => window.astra.switchEditor('planet'));
  expect(await strokes(page)).toEqual(['cities+']);
  page.once('dialog', (d) => d.accept());
  await page.click('#randomize');
  await expect.poll(() => strokes(page)).toEqual([]);
});

test('pinceau sur écran tactile : un doigt peint, deux doigts zooment et tournent', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.route('**/api/library/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  await open(page);
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('.tabs button[data-tab="manual"]')!.click());
  await startPainting(page, 'villes');
  const { cx, cy } = await center(page);
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const distance = () => page.evaluate(() => window.astra.viewer.camera.position.length() as number);
  // Pincer, le premier doigt posé sur la planète : zoom, aucun coup.
  const before = await distance();
  await touch('touchStart', [[cx - 20, cy]]);
  await touch('touchStart', [[cx - 20, cy], [cx + 20, cy]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 20 - i * 10, cy], [cx + 20 + i * 10, cy]]);
  await touch('touchEnd', []);
  await expect.poll(distance).toBeLessThan(before - 0.2);
  expect(await strokes(page)).toEqual([]);
  // Un doigt : un coup.
  await touch('touchStart', [[cx - 30, cy + 10]]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [[cx - 30 + i * 10, cy + 10]]);
  await touch('touchEnd', []);
  await expect.poll(() => strokes(page)).toEqual(['cities+']);
  await context.close();
});
