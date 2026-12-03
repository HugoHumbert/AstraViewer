// Vues : composition, autocomplétion, panneau « Dans la scène », réglages, déplacement, ajout à la main.
import { expect, test } from '@playwright/test';
import { linkTo } from '../shared/link';
import { collectErrors, open, showPrompt, viewStats } from './helpers';

test('vues : composition affichée dans le cadre 16:9, exports image et scène', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="view"]');
  await page.waitForTimeout(500);
  await expect(page.locator('.view-frame')).toBeVisible();
  // Composition fournie directement (sans IA) : une planète à droite, une lune et une étoile.
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [
      { type: 'planet', name: 'Tata', params: {}, x: 0.6, y: 0, size: 0.6, sourceId: null },
      { type: 'planet', name: 'Lune', params: { terrain: { craters: 0.8 }, ocean: { level: 0 }, atmosphere: { enabled: false } }, x: -0.6, y: 0.5, size: 0.1, sourceId: null },
      { type: 'star', name: 'Soleil', params: {}, x: -0.3, y: -0.4, size: 0.05, sourceId: null },
    ];
    window.astra.setParams(p);
  });
  await page.waitForTimeout(1200);
  const stage = await page.evaluate(() => ({
    planets: window.astra.editors.view.stage.planets.length,
    stars: window.astra.editors.view.stage.stars.length,
    composition: window.astra.viewer.composition,
  }));
  expect(stage).toEqual({ planets: 2, stars: 1, composition: { fov: 45, aspect: 16 / 9 } });
  expect((await viewStats(page)).std).toBeGreaterThan(5);

  for (const [id, ext] of [['png-1080', '.png'], ['glb-scene', '.glb']]) {
    await page.click('#export-btn');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-export="${id}"]`)]);
    expect(dl.suggestedFilename().endsWith(ext)).toBe(true);
    if (ext === '.glb') {
      const buf = await (await import('node:fs/promises')).readFile(await dl.path());
      const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
      expect(json.cameras).toHaveLength(1);
      expect(json.extensionsUsed).toContain('KHR_lights_punctual');
      expect(json.nodes.map((n: any) => n.name)).toEqual(expect.arrayContaining(['Tata', 'Lune', 'Soleil']));
    }
  }
  // En quittant les vues, plus de cadre imposé.
  await page.click('.modes button[data-type="planet"]');
  expect(await page.evaluate(() => window.astra.viewer.composition)).toBeNull();
  await expect(page.locator('.view-frame')).toBeHidden();
  expect(errors).toEqual([]);
});

test('vues : autocomplétion des noms de la bibliothèque dans le prompt', async ({ page }) => {
  // Bibliothèque simulée : le test ne touche pas aux objets enregistrés.
  const fake: Record<string, { id: string; name: string }[]> = {
    planet: [{ id: 'gv-1', name: 'Géante Violette' }, { id: 'tata-1', name: 'Tata' }],
    skybox: [{ id: 'neb-1', name: 'Nébuleuse rouge' }],
  };
  await page.route(/\/api\/library\/(planet|star|blackhole|asteroids|skybox)$/, (route) => {
    const type = route.request().url().split('/').pop()!;
    route.fulfill({ json: (fake[type] ?? []).map((e) => ({ ...e, type, updatedAt: '2026-01-01', thumb: null })) });
  });
  await open(page);
  await showPrompt(page);
  const prompt = page.locator('#prompt');
  // Hors des vues : pas de suggestions.
  await prompt.fill('');
  await prompt.pressSequentially('avec @');
  await expect(page.locator('.suggestions')).toBeHidden();

  await page.click('.modes button[data-type="view"]');
  await expect(page.locator('#prompt-hint')).toBeVisible();
  await prompt.fill('');
  await prompt.pressSequentially('la skybox @');
  await expect(page.locator('.suggestions li')).toHaveCount(3);
  await prompt.pressSequentially('nebu');
  await expect(page.locator('.suggestions li')).toHaveCount(1);
  await prompt.press('Enter');
  await expect(prompt).toHaveValue('la skybox « Nébuleuse rouge » ');
  await expect(page.locator('.suggestions')).toBeHidden();

  // Sans « @ », pas de suggestion ; avec « @ », un nom en plusieurs mots, choix à la souris.
  await prompt.pressSequentially('et à droite la Géante');
  await expect(page.locator('.suggestions')).toBeHidden();
  await prompt.pressSequentially(' @gé');
  await expect(page.locator('.suggestions li')).toHaveCount(1);
  await page.locator('.suggestions li').first().dispatchEvent('mousedown');
  await expect(prompt).toHaveValue('la skybox « Nébuleuse rouge » et à droite la Géante « Géante Violette » ');
  // Échap ferme la liste.
  await prompt.pressSequentially('@');
  await expect(page.locator('.suggestions')).toBeVisible();
  await prompt.press('Escape');
  await expect(page.locator('.suggestions')).toBeHidden();
});

test('vues : le trou noir ne laisse pas de fantôme des planètes dans le fond', async ({ page }) => {
  await open(page);
  // Qualité moyenne : le trou noir y lit le ciel dans une cubemap capturée (en haute, il le calcule).
  await page.evaluate(() => window.astra.applyQuality('medium'));
  await page.click('.modes button[data-type="view"]');
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [
      { type: 'planet', name: 'A', params: {}, x: -0.4, y: 0, size: 0.6, sourceId: null },
      { type: 'blackhole', name: 'B', params: {}, x: 0.6, y: -0.3, size: 0.25, sourceId: null },
    ];
    window.astra.setParams(p);
  });
  await page.waitForTimeout(800);
  // La caméra passe au-delà de la planète : l'image doit être la même que sans planète du tout.
  const shot = () =>
    page.evaluate(async () => {
      const v = window.astra.viewer;
      v.camera.position.set(0, 0, -8);
      v.controls.target.set(0, 0, -8.01);
      v.controls.update();
      await new Promise((r) => setTimeout(r, 300));
      const blob: Blob = await v.capture(480, 270, 1);
      const c = new OffscreenCanvas(480, 270);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(await createImageBitmap(blob), 0, 0);
      return Array.from(ctx.getImageData(60, 60, 140, 140).data);
    });
  const withPlanet = await shot();
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = p.scene.elements.filter((e: { type: string }) => e.type !== 'planet');
    window.astra.setParams(p);
  });
  await page.waitForTimeout(800);
  const without = await shot();
  let diff = 0;
  for (let i = 0; i < withPlanet.length; i += 4) diff += Math.abs(withPlanet[i] - without[i]) + Math.abs(withPlanet[i + 1] - without[i + 1]) + Math.abs(withPlanet[i + 2] - without[i + 2]);
  expect(diff / (withPlanet.length / 4) / 3).toBeLessThan(4);
  await page.evaluate(() => window.astra.applyQuality('auto'));
});

test('vues : cadrage, lumière et textures restent justes en changeant d’onglet', async ({ page }) => {
  await open(page);
  // On vole un peu dans les astéroïdes, puis on ouvre une vue : elle repart de son point de vue.
  await page.click('.modes button[data-type="asteroids"]');
  await page.evaluate(() => window.astra.viewer.camera.position.set(40, 5, -30));
  await page.click('.modes button[data-type="view"]');
  expect(await page.evaluate(() => window.astra.viewer.camera.position.length())).toBeLessThan(0.1);

  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.light = { azimuth: -60, elevation: 0 };
    p.scene.elements = [{ type: 'planet', name: 'A', params: {}, x: 0, y: 0, size: 0.05, sourceId: null }];
    window.astra.setParams(p);
  });
  await page.waitForTimeout(400);
  const small = await page.evaluate(() => window.astra.editors.view.stage.planets[0].width);
  // Même planète, beaucoup plus grande à l'écran : textures plus fines sans reconstruction.
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements[0].size = 1.2;
    window.astra.setParams(p);
  });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.astra.editors.view.stage.planets[0].width)).toBeGreaterThan(small);

  // Retour aux planètes : la lumière du panneau revient (pas celle de la vue), le champ aussi.
  await page.click('.modes button[data-type="planet"]');
  const after = await page.evaluate(() => ({ x: window.astra.viewer.sunDir.x, fov: window.astra.viewer.camera.fov }));
  expect(after.x).toBeGreaterThan(0); // panneau : azimut 80, la lumière vient de la droite
  expect(after.fov).toBe(35);
});

test('vues : panneau « Dans la scène », enregistrement des objets modifiés, mise à jour automatique', async ({ page }) => {
  // Bibliothèque simulée en mémoire : le test ne touche pas aux objets enregistrés.
  const lib: Record<string, { id: string; type: string; name: string; version: number; params: any; createdAt: string; updatedAt: string }> = {};
  let clock = 1;
  await page.route(/\/api\/library\/(planet|star|blackhole|asteroids|skybox)(\/[^/]+)?$/, async (route) => {
    const url = new URL(route.request().url());
    const [, , , type, id] = url.pathname.split('/');
    const method = route.request().method();
    if (!id) return route.fulfill({ json: Object.values(lib).filter((e) => e.type === type).map((e) => ({ ...e, thumb: null })) });
    const key = `${type}/${id}`;
    if (method === 'PUT') {
      const body = route.request().postDataJSON();
      lib[key] = { id, type, name: body.name, version: 1, params: body.params, createdAt: 'x', updatedAt: `t${clock++}` };
      return route.fulfill({ json: lib[key] });
    }
    return lib[key] ? route.fulfill({ json: lib[key] }) : route.fulfill({ status: 404, json: { error: 'Objet introuvable' } });
  });
  await open(page);

  // Une planète enregistrée « A » (paramètres validés pris dans l'application).
  const planetA = await page.evaluate(() => structuredClone(window.astra.state.params));
  lib['planet/a-1'] = { id: 'a-1', type: 'planet', name: 'A', version: 1, params: planetA, createdAt: 'x', updatedAt: 't0' };

  await page.click('.modes button[data-type="view"]');
  await page.evaluate((planetA) => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [
      { type: 'planet', name: 'A', params: planetA, x: 0.4, y: 0, size: 0.5, sourceId: 'a-1', sourceUpdatedAt: 't0', sourceHash: null },
      { type: 'blackhole', name: 'B', params: {}, x: -0.5, y: 0, size: 0.3, sourceId: null, sourceUpdatedAt: null, sourceHash: null },
    ];
    window.astra.setParams(p);
  }, planetA);
  await page.click('.modes button[data-type="planet"]');
  await page.click('.modes button[data-type="view"]');
  const rows = page.locator('#scene-panel .scene-list li');
  await expect(rows).toHaveCount(3); // fond + A + B
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'linked');
  await expect(rows.nth(2)).toHaveAttribute('data-status', 'new');

  // A retouchée dans la vue (comme après « ajoute des anneaux à A ») : modifiée, B inchangé.
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements[0].params.rings.enabled = true;
    window.astra.setParams(p);
  });
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'modified');
  await expect(page.locator('#scene-panel .scene-save-all')).toHaveText(/\(3\)/) // fond par défaut + A + B;
  await rows.nth(1).getByRole('button', { name: /Enregistrer/ }).click();
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'linked');
  expect(lib['planet/a-1'].params.rings.enabled).toBe(true);

  // L'original change ailleurs (onglet Planètes) : la vue reprend la nouvelle version toute seule.
  lib['planet/a-1'] = { ...lib['planet/a-1'], params: { ...lib['planet/a-1'].params, seed: 4242 }, updatedAt: `t${clock++}` };
  await page.click('.modes button[data-type="planet"]');
  await page.click('.modes button[data-type="view"]');
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.elements[0].params.seed)).toBe(4242);
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'linked');

  // « Tout enregistrer » ajoute le trou noir B, nouveau, à la bibliothèque.
  await rows.nth(2).getByRole('button', { name: /Enregistrer/ }).click();
  await expect(rows.nth(2)).toHaveAttribute('data-status', 'linked');
  expect(Object.keys(lib).some((k) => k.startsWith('blackhole/'))).toBe(true);
});

test('vues : curseurs de position et de taille par objet ; un rayon changé dans la bibliothèque se voit dans la vue', async ({ page }) => {
  const errors = collectErrors(page);
  // Bibliothèque simulée : la planète « Tata » (rayon 6371 km), puis agrandie (12 742 km).
  const tata = { id: 'tata-1', type: 'planet', name: 'Tata', version: 5, params: { radiusKm: 6371 } as any, createdAt: 'a', updatedAt: 'v1' };
  await page.route(/\/api\/library\/(planet|star|blackhole|galaxy|asteroids|skybox|view)(\/[^/]+)?$/, (route) => {
    const url = route.request().url();
    if (/\/planet\/tata-1$/.test(url)) return route.fulfill({ json: tata });
    return route.fulfill({ json: /\/planet$/.test(url) ? [{ id: 'tata-1', type: 'planet', name: 'Tata', updatedAt: tata.updatedAt, thumb: null }] : [] });
  });
  // Vignette de l'original (panneau « Dans la scène ») : une image d'un pixel.
  await page.route(/\/api\/library\/planet\/tata-1\/thumb\.png$/, (route) =>
    route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') }),
  );
  await open(page);
  await page.click('.modes button[data-type="view"]');
  await page.waitForTimeout(500);
  const place = (link: object) => page.evaluate(({ params, link }) => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [
      { type: 'planet', name: 'Tata', params, x: 0.3, y: 0, size: 0.4, ...link },
      { type: 'asteroids', name: 'Rochers', params: {}, x: 0, y: 0, size: 0.3, sourceId: null },
    ];
    window.astra.setParams(p);
  }, { params: tata.params, link });
  // La vue valide (complète) les paramètres copiés : l'original et le lien portent sur cette version.
  await place({ sourceId: null });
  tata.params = await page.evaluate(() => window.astra.state.params.scene.elements[0].params);
  await place(linkTo('tata-1', 'v1', tata.params));
  await page.click('.tabs button[data-tab="manual"]');
  const section = page.locator('details.scene-elements');
  await section.locator('summary').click();
  await expect(section.locator('.moon-card')).toHaveCount(2);
  await expect(section.locator('.moon-card').nth(0).locator('input[type=range]')).toHaveCount(3);
  await expect(section.locator('.moon-card').nth(1).locator('input[type=range]')).toHaveCount(0); // astéroïdes
  // Taille et position saisies : la scène suit.
  const size = section.locator('.moon-card').nth(0).locator('input[type=number]').nth(2);
  await size.fill('0.8');
  await size.dispatchEvent('change');
  const x = section.locator('.moon-card').nth(0).locator('input[type=number]').nth(0);
  await x.fill('-0.5');
  await x.dispatchEvent('change');
  await expect.poll(() => page.evaluate(() => window.astra.editors.view.stage.planets[0].element)).toMatchObject({ x: -0.5, size: 0.8 });
  expect(await page.evaluate(() => window.astra.state.dirty)).toBe(true);

  // L'original double de rayon : en revenant sur la vue, la copie est reprise et double de taille à l'écran.
  tata.params = { ...tata.params, radiusKm: 12742 };
  tata.updatedAt = 'v2';
  await page.click('.modes button[data-type="planet"]');
  await page.click('.modes button[data-type="view"]');
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.elements[0].params.radiusKm)).toBe(12742);
  expect(await page.evaluate(() => window.astra.state.params.scene.elements[0].size)).toBeCloseTo(1.6, 5);
  expect(errors).toEqual([]);
});

test('vues : mode Objets, choisir un objet et le glisser dans l’image (poignée à flèches)', async ({ page }) => {
  const errors = collectErrors(page);
  await page.route(/\/api\/library\/(planet|star|blackhole|galaxy|asteroids|skybox|view)(\/[^/]+)?$/, (route) => route.fulfill({ json: [] }));
  await open(page);
  await page.click('.modes button[data-type="view"]');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [{ type: 'planet', name: 'Tata', params: {}, x: 0.3, y: 0, size: 0.4, sourceId: null }];
    window.astra.setParams(p);
  });
  await expect(page.locator('#view-tools')).toBeVisible();
  await page.click('#view-tools [data-tool="objects"]');
  await expect(page.locator('#view-tools [data-tool="objects"]')).toHaveClass(/active/);
  const frame = (await page.locator('.view-frame').boundingBox())!;
  const at = (x: number, y: number) => ({ x: frame.x + ((x + 1) / 2) * frame.width, y: frame.y + ((1 - y) / 2) * frame.height });
  // Saisie à côté du centre (la poignée y est dessinée), glissement vers la gauche.
  const start = at(0.3, -0.2);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const end = at(-0.2, -0.2);
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#view-tools .view-selected')).toHaveText('Tata');
  const e = await page.evaluate(() => window.astra.state.params.scene.elements[0]);
  expect(e.x).toBeCloseTo(-0.2, 1);
  expect(e.y).toBeCloseTo(0, 1);
  expect(e.size).toBeCloseTo(0.4, 1);
  expect(await page.evaluate(() => window.astra.state.dirty)).toBe(true);
  // Molette sur l'objet : il recule (plus petit à l'écran), à la même place ; la caméra ne bouge pas.
  const cam = await page.evaluate(() => window.astra.viewer.camera.position.toArray());
  await page.mouse.move(end.x, end.y);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 100);
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.elements[0].size)).toBeLessThan(0.36);
  expect(await page.evaluate(() => window.astra.state.params.scene.elements[0].x)).toBeCloseTo(-0.2, 1);
  expect(await page.evaluate(() => window.astra.viewer.camera.position.toArray())).toEqual(cam);
  // Poignée toujours dessinée après un export PNG (la capture laissait le rendu sur une cible hors écran).
  const redPixels = async () => page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 80 && d[i + 2] < 80) red++;
    return red;
  }, (await page.locator('.view-frame').screenshot()).toString('base64'));
  expect(await redPixels()).toBeGreaterThan(30);
  await page.evaluate(() => window.astra.editors.view.export('png-1080', 'essai'));
  await page.waitForTimeout(200);
  expect(await redPixels()).toBeGreaterThan(30);
  // Les curseurs des réglages suivent.
  await page.click('.tabs button[data-tab="manual"]');
  const section = page.locator('details.scene-elements');
  if (!(await section.evaluate((d) => (d as HTMLDetailsElement).open))) await section.locator('summary').click();
  expect(Number(await section.locator('.moon-card input[type=number]').nth(0).inputValue())).toBeCloseTo(-0.2, 1);
  await page.screenshot({ path: 'test-results/view-move-tool.png' });
  // Clic dans le vide : plus d'objet choisi ; retour au mode Caméra.
  const empty = at(0.8, 0.7);
  await page.mouse.click(empty.x, empty.y);
  await expect(page.locator('#view-tools .view-selected')).toBeHidden();
  await page.click('#view-tools [data-tool="camera"]');
  // « Revenir au cadrage » n'apparaît que si la caméra a quitté le point de vue de la vue.
  await expect(page.locator('#view-reframe')).toBeHidden();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyW');
  await expect(page.locator('#view-reframe')).toBeVisible();
  await page.locator('#view-tools').screenshot({ path: 'test-results/view-tools.png' });
  await page.click('#view-reframe');
  await expect(page.locator('#view-reframe')).toBeHidden();
  expect(errors).toEqual([]);
});

test('vues : ajouter à la main un objet de la bibliothèque, un fond, une fiche exportée ; retirer un objet', async ({ page }) => {
  const errors = collectErrors(page);
  const tata = { id: 'tata-1', type: 'planet', name: 'Tata', version: 5, params: {} as any, createdAt: 'a', updatedAt: 'v1' };
  const brume = { id: 'brume-1', type: 'skybox', name: 'Brume', version: 1, params: {} as any, createdAt: 'a', updatedAt: 'v1' };
  const entry = (o: typeof tata) => ({ id: o.id, type: o.type, name: o.name, updatedAt: o.updatedAt, thumb: null });
  // Bibliothèque simulée, en lecture seule (rien n'est écrit dans la vraie).
  await page.route(/\/api\/library\//, (route) => {
    if (route.request().method() !== 'GET') return route.abort();
    const url = route.request().url();
    if (/\/planet\/tata-1$/.test(url)) return route.fulfill({ json: tata });
    if (/\/skybox\/brume-1$/.test(url)) return route.fulfill({ json: brume });
    return route.fulfill({ json: /\/planet$/.test(url) ? [entry(tata)] : /\/skybox$/.test(url) ? [entry(brume)] : [] });
  });
  await open(page);
  await page.click('.modes button[data-type="view"]');
  await page.waitForTimeout(300);

  // Fiche complète, comme le serveur l'enregistre (la vue la valide de même) : lue en passant par la vue.
  tata.params = await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [{ type: 'planet', name: 'x', params: {}, x: 0, y: 0, size: 0.3, sourceId: null }];
    window.astra.setParams(p);
    const params = window.astra.state.params.scene.elements[0].params;
    p.scene.elements = [];
    window.astra.setParams(p);
    return params;
  });
  await page.click('#scene-panel .scene-add');
  await expect(page.locator('.add-menu')).toBeVisible();
  await expect(page.locator('.add-list button')).toHaveCount(2);
  await page.fill('.add-search', 'tat');
  await expect(page.locator('.add-list button')).toHaveCount(1);
  await page.locator('.add-list button').click();
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.elements.map((e: any) => e.name))).toEqual(['Tata']);
  const el = await page.evaluate(() => window.astra.state.params.scene.elements[0]);
  expect(el).toMatchObject({ x: 0, y: 0, sourceId: 'tata-1' });
  await expect(page.locator('#scene-panel li[data-index="0"] .badge')).toHaveText(/bibliothèque|library/);
  // Prêt à être glissé : mode Objets, objet choisi.
  await expect(page.locator('#view-tools [data-tool="objects"]')).toHaveClass(/active/);
  await expect(page.locator('#view-tools .view-selected')).toHaveText('Tata');

  // Une skybox remplace le fond.
  await page.click('#scene-panel .scene-add');
  await page.locator('.add-list button[data-type="skybox"]').click();
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.skybox.name)).toBe('Brume');

  // Fiche exportée : ajoutée à la vue (pas d'ouverture dans l'onglet Planètes).
  await page.locator('#import-file').setInputFiles({ name: 'lune.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ type: 'planet', name: 'Lune', version: 5, params: {} })) });
  await page.locator('.choose-actions button', { hasText: /Ajouter à la vue|Add to the view/ }).click();
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.elements.map((e: any) => e.name))).toEqual(['Tata', 'Lune']);
  await expect(page.locator('.modes button[data-type="view"]')).toHaveClass(/active/);
  const [a, b] = await page.evaluate(() => window.astra.state.params.scene.elements);
  expect(Math.hypot((a.x - b.x) * 16 / 9, a.y - b.y)).toBeGreaterThanOrEqual(a.size + b.size - 1e-6);
  await page.screenshot({ path: 'test-results/view-add.png' });

  // Retirer.
  await page.locator('#scene-panel li[data-index="0"] button', { hasText: /Retirer|Remove/ }).click();
  // Icônes du menu Paramètres.
  await page.click('#settings-btn');
  await expect(page.locator('#settings-menu .setting-label .icon')).toHaveCount(3);
  await page.locator('#settings-menu').screenshot({ path: 'test-results/settings-icons.png' });
  await page.click('#settings-btn');
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.elements.map((e: any) => e.name))).toEqual(['Lune']);
  expect(errors).toEqual([]);
});
