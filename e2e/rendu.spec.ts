// Moteur de rendu : chargement, filet NaN, captures, qualité, perte de la carte, panneau Photo.
import { expect, test } from '@playwright/test';
import { collectErrors, open, viewStats } from './helpers';

test('chargement : indicateur affiché puis retiré, shaders compilés d’avance', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#loading .spinner')).toBeVisible();
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#loading')).toHaveText(/.+/);
  // Le trou noir est compilé en arrière-plan : son premier affichage ne fige plus la page (≈ 1,5 s avant).
  await page.waitForTimeout(3000);
  const ms = await page.evaluate(async () => {
    const t = performance.now();
    window.astra.switchEditor('blackhole');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t;
  });
  expect(ms).toBeLessThan(500);
  expect(errors).toEqual([]);
});

test('filet de sécurité : NaN, infinis et valeurs aberrantes sont neutralisés avant le bloom', async ({ page }) => {
  await open(page);
  const out = await page.evaluate(() =>
    window.astra.sanitizePixels([NaN, 0.5, Infinity, 1, -Infinity, 2, 3, 1, 5000, -2, 0.25, 1]),
  );
  // Pixel invalide → noir opaque ; valeurs valides conservées ; plafond à 1000 ; négatifs ramenés à 0.
  expect(out.slice(0, 4)).toEqual([0, 0, 0, 1]);
  expect(out.slice(4, 8)).toEqual([0, 0, 0, 1]);
  expect(out.slice(8, 12)).toEqual([1000, 0, 0.25, 1]);
});

test('les captures ne redimensionnent pas le canvas affiché (pas de flash noir)', async ({ page }) => {
  await open(page);
  const calls = await page.evaluate(async () => {
    const r = window.astra.viewer.renderer;
    const original = r.setSize.bind(r);
    let n = 0;
    r.setSize = (...args: unknown[]) => { n++; return original(...(args as [number, number, boolean?])); };
    const before = [r.domElement.width, r.domElement.height];
    await window.astra.viewer.capture(256, 256);
    await window.astra.viewer.capture(1920, 1080, 2);
    r.setSize = original;
    return { n, same: before[0] === r.domElement.width && before[1] === r.domElement.height };
  });
  expect(calls.n).toBe(0);
  expect(calls.same).toBe(true);
});

test('qualité : détectée automatiquement, forçable, mémorisée, sans changer les exports', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  const auto = await page.evaluate(() => window.astra.quality());
  expect(auto.choice).toBe('auto');
  expect(['low', 'medium', 'high']).toContain(auto.detected);
  await expect(page.locator('#quality option').first()).toContainText('RTX');
  await expect(page.locator('#quality option').nth(1)).toContainText('auto');

  await page.click('#settings-btn');
  await page.selectOption('#quality', 'low');
  await page.waitForTimeout(300);
  const low = await page.evaluate(() => window.astra.quality());
  expect(low.display.level).toBe('low');
  expect(low.render.pixelRatio).toBeLessThanOrEqual(1);
  // Les exports dépendent de la machine, pas du niveau d'affichage forcé.
  expect(low.exports).toEqual(auto.exports);
  // L'image reste correcte en qualité basse, pour chaque type d'objet.
  for (const type of ['star', 'blackhole', 'skybox', 'planet']) {
    await page.click(`.modes button[data-type="${type}"]`);
    await page.waitForTimeout(400);
    expect((await viewStats(page)).mean, type).toBeGreaterThan(1);
  }

  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  expect(await page.evaluate(() => window.astra.quality().choice)).toBe('low');
  await page.click('#settings-btn');
  await page.selectOption('#quality', 'auto');
  expect(errors).toEqual([]);
});

test('carte masquée par le navigateur : la mesure de performance choisit le niveau', async ({ page }) => {
  // Simule Firefox/Brave en mode anti-pistage : pas de nom de carte.
  await page.addInitScript(() => {
    const patch = (proto: WebGL2RenderingContext) => {
      const getExtension = proto.getExtension;
      const getParameter = proto.getParameter;
      proto.getExtension = function (this: WebGL2RenderingContext, name: string) {
        return name === 'WEBGL_debug_renderer_info' ? null : getExtension.call(this, name as never);
      } as typeof proto.getExtension;
      proto.getParameter = function (p: number) {
        return p === 0x1f01 ? 'WebKit WebGL' : getParameter.call(this, p);
      };
    };
    patch(WebGL2RenderingContext.prototype);
  });
  await open(page);
  const q = await page.evaluate(() => window.astra.quality());
  expect(q.gpuKnown).toBe(false);
  expect(q.benchMs).toBeGreaterThan(0);
  // Sur la machine de test (GPU dédié), la mesure doit conclure au niveau haut.
  expect(q.detected).toBe('high');
  await expect(page.locator('#quality option').first()).toContainText('masquée');
  expect((await viewStats(page)).std).toBeGreaterThan(10); // la planète est bien là
});

test('perte de la carte graphique : rendu suspendu, message, reprise en qualité basse', async ({ page }) => {
  await open(page);
  await expect(page.locator('#gpu-lost')).toBeHidden();
  await page.evaluate(() => window.astra.loseContext());
  await expect(page.locator('#gpu-lost')).toBeVisible();
  expect(await page.evaluate(() => window.astra.viewer.contextLost)).toBe(true);
  await page.click('#gpu-reload');
  await page.waitForFunction(() => window.astra?.state);
  expect(await page.evaluate(() => window.astra.quality().choice)).toBe('low');
  await page.evaluate(() => window.astra.applyQuality('auto'));
});

test('photo : profondeur de champ, point de netteté choisi d’un clic, réglages mémorisés, export flouté', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  // Une lune, pour y faire la mise au point.
  await page.click('.tabs button[data-tab="manual"]');
  const moons = page.locator('details.moons');
  await moons.locator('summary').click();
  await moons.getByRole('button', { name: '+ Ajouter une lune' }).click();

  await page.click('#photo-panel summary');
  await expect(page.locator('[data-row="focal"] .photo-value')).toHaveText('38 mm');
  await expect(page.locator('[data-row="aperture"]')).toHaveCount(0);
  await page.locator('[data-row="dof"] input').check();
  await expect(page.locator('[data-row="aperture"] .photo-value')).toHaveText(/^f\/2[,.]8$/);
  await page.locator('[data-row="aperture"] input').fill('2');
  await expect(page.locator('[data-row="aperture"] .photo-value')).toHaveText(/^f\/1[,.]4$/);
  await expect(page.locator('.focus-mark')).toBeVisible();

  // Caméra reculée (longue focale) : plan proche éloigné, sinon nuages et sol se disputent la profondeur.
  const near = (d: number) => page.evaluate(async (d) => {
    const v = window.astra.viewer;
    v.camera.position.setLength(d);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return v.camera.near;
  }, d);
  const start = await page.evaluate(() => window.astra.viewer.camera.position.length());
  expect(await near(40)).toBeGreaterThan(0.5);
  expect(await near(start)).toBeCloseTo(start * 0.02, 3);

  // « Choisir » puis clic sur la lune : le point de netteté y va, la lune ne s'ouvre pas.
  const moon = await page.evaluate(() => {
    const v = window.astra.viewer;
    const p = window.astra.planet.moonParts[0].object.getWorldPosition(v.camera.position.clone()).project(v.camera);
    const r = document.querySelector('#viewport')!.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, u: (p.x + 1) / 2, v: (p.y + 1) / 2 };
  });
  await page.locator('.photo-pick').click();
  await expect(page.locator('.focus-hint')).toBeVisible();
  await page.mouse.click(moon.x, moon.y);
  await expect(page.locator('.focus-hint')).toBeHidden();
  await expect(page.locator('#moon-banner')).toBeHidden();
  const point = await page.evaluate(() => window.astra.viewer.photo.focusPoint);
  expect(point[0]).toBeCloseTo(moon.u, 2);
  expect(point[1]).toBeCloseTo(moon.v, 2);

  // Export : l'image floutée diffère de l'image nette (fond étoilé).
  const difference = await page.evaluate(async () => {
    const v = window.astra.viewer;
    const pixels = async () => {
      const img = await createImageBitmap(await v.capture(320, 180, 1));
      const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, 320, 180).data;
    };
    const blurred = await pixels();
    v.setPhoto({ ...v.photo, dof: false });
    const sharp = await pixels();
    v.setPhoto({ ...v.photo, dof: true });
    let sum = 0;
    for (let i = 0; i < sharp.length; i += 4) sum += Math.abs(sharp[i] - blurred[i]);
    return sum / (sharp.length / 4);
  });
  expect(difference).toBeGreaterThan(0.5);

  // Le repère se fait glisser : la netteté suit.
  const box = (await page.locator('.focus-mark').boundingBox())!;
  const view = (await page.locator('#viewport').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width * 0.25, view.y + view.height * 0.5, { steps: 5 });
  await page.mouse.up();
  const dragged = await page.evaluate(() => window.astra.viewer.photo.focusPoint);
  expect(dragged[0]).toBeCloseTo(0.25, 2);
  expect(dragged[1]).toBeCloseTo(0.5, 2);
  await expect(page.locator('#moon-banner')).toBeHidden();

  // Vues : réglages propres (enregistrés avec la vue) ou communs.
  await page.click('[data-type="view"]');
  await expect(page.locator('[data-row="focal"]')).toHaveCount(0);
  await page.locator('[data-row="own"] input').check();
  await page.locator('[data-row="aperture"] input').fill('12'); // f/8
  const ownView = await page.evaluate(() => ({ view: window.astra.state.params.scene.photo?.aperture, viewer: window.astra.viewer.photo.aperture, dirty: window.astra.state.dirty }));
  expect(ownView).toEqual({ view: 8, viewer: 8, dirty: true });
  await page.click('[data-type="planet"]');
  expect(await page.evaluate(() => window.astra.viewer.photo.aperture)).toBe(1.4);
  await page.click('[data-type="view"]');
  expect(await page.evaluate(() => window.astra.viewer.photo.aperture)).toBe(8);
  await page.locator('[data-row="own"] input').uncheck();
  expect(await page.evaluate(() => ({ view: window.astra.state.params.scene.photo, viewer: window.astra.viewer.photo.aperture }))).toEqual({ view: undefined, viewer: 1.4 });
  await page.click('[data-type="planet"]');

  // Mise au point manuelle, puis réglages retrouvés au rechargement.
  await page.locator('[data-focus="manual"]').click();
  await expect(page.locator('[data-row="distance"]')).toBeVisible();
  await expect(page.locator('[data-row="pick"]')).toHaveCount(0);
  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  expect(await page.evaluate(() => {
    const p = window.astra.viewer.photo;
    return { dof: p.dof, aperture: p.aperture, focus: p.focus };
  })).toEqual({ dof: true, aperture: 1.4, focus: 'manual' });
  expect(errors).toEqual([]);
});
