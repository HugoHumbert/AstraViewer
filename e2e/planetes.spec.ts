// Planètes : rendu, curseurs, exports, lunes, anneaux, calottes, textures.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { collectErrors, open, viewStats } from './helpers';

test('la planète par défaut s’affiche sans erreur', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  const s = await viewStats(page);
  expect(s.mean).toBeGreaterThan(10);
  expect(s.std).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

test('les curseurs modifient la planète', async ({ page }) => {
  await open(page);
  const before = await viewStats(page);
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.kind = 'gas';
    window.astra.setParams(p);
  });
  await page.waitForTimeout(500);
  const after = await viewStats(page);
  expect(Math.abs(after.mean - before.mean) + Math.abs(after.std - before.std)).toBeGreaterThan(1);
});

test('exports de planète : PNG et GLB téléchargés', async ({ page }) => {
  await open(page);
  for (const [id, ext] of [['png-1080', '.png'], ['glb-4k', '.glb']]) {
    await page.click('#export-btn');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-export="${id}"]`)]);
    expect(dl.suggestedFilename()).toMatch(new RegExp(`\\${ext}$`));
  }
});

test('la direction de la lumière n’est proposée que pour les planètes', async ({ page }) => {
  await open(page);
  await page.click('.light summary');
  await expect(page.locator('#light-az')).toBeVisible();
  await expect(page.locator('#light-exp')).toBeVisible();
  for (const type of ['star', 'blackhole', 'skybox']) {
    await page.click(`.modes button[data-type="${type}"]`);
    await expect(page.locator('#light-az')).toBeHidden();
    await expect(page.locator('#light-el')).toBeHidden();
    await expect(page.locator('#light-exp')).toBeVisible();
  }
});

test('lumière : « Réinitialiser » rend la direction, la couleur et l’exposition par défaut, mémorisées', async ({ page }) => {
  await open(page);
  await page.click('.light summary');
  await page.locator('#light-az').fill('-120');
  await page.locator('#light-exp').fill('2.5');
  await page.locator('#light-color').fill('#ff8800');
  await page.screenshot({ path: 'test-results/light-before-reset.png' });
  await page.getByRole('button', { name: 'Réinitialiser' }).first().click();
  await expect(page.locator('#light-az')).toHaveValue('80');
  await expect(page.locator('#light-el')).toHaveValue('10');
  await expect(page.locator('#light-exp')).toHaveValue('1');
  await expect(page.locator('#light-color')).toHaveValue('#ffffff');
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('astra.light')))!)).toEqual({ azimuth: 80, elevation: 10, exposure: 1, color: '#ffffff' });
  await page.locator('.light').screenshot({ path: 'test-results/light-reset.png' });
});

test('lunes et anneaux : ajouter ou retirer une lune garde les anneaux cochés', async ({ page }) => {
  await open(page);
  await page.click('.tabs button[data-tab="manual"]');
  const rings = page.locator('.controls details:not(.controls-category)', { has: page.locator('summary', { hasText: /^Anneaux$/ }) });
  await rings.locator('summary').click();
  await rings.locator('input[type=checkbox]').first().check();
  const moons = page.locator('details.moons');
  await moons.locator('summary').click();
  await moons.getByRole('button', { name: '+ Ajouter une lune' }).click();
  const state = () => page.evaluate(() => ({ rings: window.astra.state.params.rings.enabled, moons: window.astra.state.params.moons.length }));
  expect(await state()).toEqual({ rings: true, moons: 1 });
  await expect(rings.locator('input[type=checkbox]').first()).toBeChecked();
  page.once('dialog', (d) => d.accept());
  await moons.locator('.moon-card').getByRole('button', { name: 'Supprimer' }).click();
  expect(await state()).toEqual({ rings: true, moons: 0 });
});

test('lunes : ajout une à une, ouverture par clic, retour à la planète, enregistrement, GLB', async ({ page }) => {
  const errors = collectErrors(page);
  const saved: string[] = [];
  await page.route(/\/api\/library\/planet(\/[^/]+)?$/, (route) => {
    if (route.request().method() === 'PUT') {
      saved.push(route.request().postDataJSON().name);
      const body = route.request().postDataJSON();
      return route.fulfill({ json: { id: 'x', type: 'planet', name: body.name, version: 5, params: body.params, createdAt: 'a', updatedAt: 'b' } });
    }
    return route.fulfill({ json: [] });
  });
  await open(page);
  await page.click('.tabs button[data-tab="manual"]');
  const section = page.locator('details.moons');
  await section.locator('summary').click();
  await section.getByRole('button', { name: '+ Ajouter une lune' }).click();
  await section.getByRole('button', { name: '+ Ajouter une lune' }).click();
  await expect(section.locator('.moon-card')).toHaveCount(2);
  await expect(section.locator('summary')).toHaveText('Lunes (2/5)');
  await expect(section.locator('.moon-card').first().locator('input[type=range]')).toHaveCount(4);
  // Le rayon de la planète change la taille de la lune à côté d'elle.
  const ratio = () => page.evaluate(() => window.astra.planet.moonParts[0].radius);
  const before = await ratio();
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.radiusKm *= 2;
    window.astra.setParams(p);
  });
  await expect.poll(ratio).toBeCloseTo(before / 2, 3);
  // La caméra a reculé pour montrer les lunes.
  expect(await page.evaluate(() => window.astra.viewer.camera.position.length())).toBeGreaterThan(6);
  await page.waitForTimeout(600);

  // Clic sur la première lune dans la vue : proposition d'enregistrer la planète (nouvelle, non enregistrée).
  const at = await page.evaluate(() => {
    const v = window.astra.viewer;
    const w = window.astra.planet.moonParts[0].object.getWorldPosition(v.camera.position.clone()).project(v.camera);
    const r = v.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((w.x + 1) / 2) * r.width, y: r.top + ((1 - w.y) / 2) * r.height };
  });
  await page.mouse.click(at.x, at.y);
  const dialog = page.locator('dialog.choose');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Modifier sans enregistrer' }).click();
  await expect(page.locator('#moon-banner')).toBeVisible();
  await expect(page.locator('#name')).toHaveValue('Lune I');
  await expect(page.locator('details.moons')).toHaveCount(0); // pas de lune de lune

  // On retouche la lune (une mer), puis retour : la planète la reprend, marquée modifiée.
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.ocean.level = 0.5;
    window.astra.setParams(p);
  });
  await page.locator('#moon-banner button').click();
  await expect(page.locator('#moon-banner')).toBeHidden();
  const back = await page.evaluate(() => ({ name: window.astra.state.name, moon: window.astra.state.params.moons[0].params.ocean.level, n: window.astra.state.params.moons.length }));
  expect(back).toEqual({ name: 'Nouvelle planète', moon: 0.5, n: 2 });

  // « Enregistrer et modifier la lune » : la planète est enregistrée avant l'ouverture.
  await page.locator('details.moons .moon-card').nth(1).getByRole('button', { name: 'Modifier' }).click();
  await dialog.getByRole('button', { name: 'Enregistrer et modifier la lune' }).click();
  await expect(page.locator('#moon-banner')).toBeVisible();
  expect(saved).toEqual(['Nouvelle planète']);
  // Enregistrer pendant l'édition de la lune : retour à la planète, qui est enregistrée avec sa lune.
  // La vignette montre la planète, pas la lune encore affichée (le calcul attendait l'image suivante).
  await page.evaluate(() => {
    const v = window.astra.viewer;
    const capture = v.capture.bind(v);
    v.capture = (...args: unknown[]) => {
      (window as any).capturedMoons = window.astra.editors.planet.params.moons.length;
      return capture(...args);
    };
  });
  await page.click('#save');
  await expect(page.locator('#moon-banner')).toBeHidden();
  await expect.poll(() => saved.length).toBe(2);
  expect(await page.evaluate(() => (window as any).capturedMoons)).toBe(2);

  await page.click('#export-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="glb-4k"]')]);
  const bytes = await readFile((await dl.path())!);
  const json = bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8');
  expect(json).toContain('"lune_1"');
  expect(json).toContain('"lune_2"');
  expect(errors).toEqual([]);
});

test('calotte de plus de 100 % : pas de coupure nette à l’équateur', async ({ page }) => {
  await open(page);
  const rows = await page.evaluate(async () => {
    const p = structuredClone(window.astra.state.params);
    Object.assign(p.ice, { caps: 0.74, balance: -0.59, color: '#ffffff' });
    Object.assign(p.clouds, { coverage: 0 });
    window.astra.setParams(p);
    await new Promise((r) => setTimeout(r, 1200));
    const c = window.astra.planet.baker.toCanvas('map');
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    // Part de glace (pixels presque blancs) sur une ligne de la carte, à une latitude donnée.
    const white = (lat: number) => {
      const y = Math.round(((90 - lat) / 180) * (c.height - 1));
      let n = 0;
      for (let x = 0; x < c.width; x++) {
        const k = (y * c.width + x) * 4;
        if (d[k] > 200 && d[k + 1] > 200 && d[k + 2] > 200) n++;
      }
      return n / c.width;
    };
    return { south: white(-1), north: white(1), beyond: white(5) };
  });
  // Avant : tout l'hémisphère sud blanc et presque rien juste au nord (coupure droite).
  // La calotte sud (0,74 × 1,59 > 1) doit déborder au-delà de l'équateur, sans saut.
  expect(Math.abs(rows.south - rows.north)).toBeLessThan(0.1);
  expect(rows.beyond).toBeGreaterThan(0.5);
});

test('sans océan, le sol garde ses couleurs (comme avec un tout petit océan)', async ({ page }) => {
  await open(page);
  const mean = (level: number) =>
    page.evaluate(async (level) => {
      const p = structuredClone(window.astra.state.params);
      p.ocean.level = level;
      p.clouds.coverage = 0;
      p.ice.caps = 0;
      window.astra.setParams(p);
      await new Promise((r) => setTimeout(r, 1200));
      const c = window.astra.planet.baker.toCanvas('map');
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const m = [0, 0, 0];
      for (let k = 0; k < d.length; k += 4) for (let j = 0; j < 3; j++) m[j] += d[k + j];
      return m.map((v) => v / (d.length / 4));
    }, level);
  const dry = await mean(0);
  const tiny = await mean(0.02);
  // Avant : à 0, tout le sol passait en roche et neige (gris clair).
  for (let j = 0; j < 3; j++) expect(Math.abs(dry[j] - tiny[j])).toBeLessThan(12);
});

test('planète : textures refaites seulement si elles changent, ombre portée seulement avec des anneaux', async ({ page }) => {
  await open(page);
  await page.waitForTimeout(500);
  const probe = () =>
    page.evaluate(() => {
      const planet = window.astra.planet;
      const w = window as any;
      if (!w.__bakes) {
        w.__bakes = 0;
        const bake = planet.baker.bake.bind(planet.baker);
        planet.baker.bake = (...a: any[]) => (w.__bakes++, bake(...a));
      }
      return { bakes: w.__bakes, shadow: planet.surface.castShadow };
    });
  const change = (fn: string) =>
    page.evaluate((fn) => {
      const p = structuredClone(window.astra.state.params);
      new Function('p', fn)(p);
      window.astra.setParams(p);
    }, fn);
  const start = await probe();
  expect(start.shadow).toBe(false);
  // Atmosphère, anneaux, inclinaison : pas de nouveau précalcul.
  await change('p.atmosphere.density = 0.9; p.orientation.tilt = 30; p.rings.enabled = true');
  await expect.poll(async () => (await probe()).shadow).toBe(true);
  expect((await probe()).bakes).toBe(start.bakes);
  // Le relief change les textures.
  await change('p.terrain.mountains = 0.9');
  await expect.poll(async () => (await probe()).bakes).toBeGreaterThan(start.bakes);
});
