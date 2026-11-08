// Autres objets : skyboxes, étoiles et systèmes, trous noirs, galaxies, astéroïdes, éruptions.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { linkTo } from '../shared/link';
import { collectErrors, open, viewStats } from './helpers';

test('le mode skybox affiche un ciel et garde un état séparé', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.fill('#name', 'Ma planète');
  await page.click('.modes button[data-type="skybox"]');
  await page.waitForTimeout(800);
  await expect(page.locator('#name')).toHaveValue('Nouvelle skybox');
  await expect(page.locator('#new')).toHaveText('+ Nouvelle skybox');
  const s = await viewStats(page);
  expect(s.mean).toBeGreaterThan(1);
  await page.click('.modes button[data-type="planet"]');
  await expect(page.locator('#name')).toHaveValue('Ma planète');
  expect(errors).toEqual([]);
});

test('le mode étoile s’affiche sans erreur et exporte un GLB', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="star"]');
  await page.waitForTimeout(800);
  const s = await viewStats(page);
  expect(s.mean).toBeGreaterThan(10);
  // Éruptions : arcs présents par défaut, absents à 0, exportés dans le GLB.
  const arcs = () => page.evaluate(() => {
    const e = window.astra.editors.star.star.eruptions;
    return e.visible ? e.geometry.getAttribute('position').count : 0;
  });
  expect(await arcs()).toBeGreaterThan(0);
  await page.click('#export-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="glb-4k"]')]);
  expect(dl.suggestedFilename()).toMatch(/\.glb$/);
  const bytes = await readFile((await dl.path())!);
  expect(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')).toContain('"eruptions"');
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.eruptions.count = 0;
    window.astra.setParams(p);
  });
  await expect.poll(arcs).toBe(0);
  expect(errors).toEqual([]);
});

test('export HDR d’une skybox : en-tête Radiance valide', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="skybox"]');
  await page.waitForTimeout(500);
  const header = await page.evaluate(async () => {
    const blob: Blob = window.astra.viewer.sky.exportHdr(512);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { text: new TextDecoder().decode(bytes.slice(0, 80)), size: bytes.length };
  });
  expect(header.text).toMatch(/^#\?RADIANCE\nFORMAT=32-bit_rle_rgbe\n/);
  expect(header.text).toContain('-Y 256 +X 512');
  expect(header.size).toBeGreaterThan(512 * 256 * 4);
});

test('le choix du fond est visible pour les planètes et les étoiles, pas pour les skyboxes', async ({ page }) => {
  await open(page);
  await expect(page.locator('#background')).toBeVisible();
  await page.click('.modes button[data-type="star"]');
  await expect(page.locator('#background')).toBeVisible();
  await page.click('.modes button[data-type="skybox"]');
  await expect(page.locator('#background')).toBeHidden();
});

test('le mode trou noir s’affiche sans erreur, avec une ombre noire au centre', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="blackhole"]');
  await page.waitForTimeout(1000);
  // Vue de face pour avoir l'ombre au centre de l'image.
  await page.evaluate(() => window.astra.viewer.camera.position.set(0, 2, 8));
  await page.waitForTimeout(300);
  const center = await page.evaluate(async () => {
    const blob: Blob = await window.astra.viewer.capture(200, 200, 1);
    const c = new OffscreenCanvas(200, 200);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(await createImageBitmap(blob), 0, 0);
    const d = ctx.getImageData(95, 95, 10, 10).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum / (d.length / 4) / 3;
  });
  // Le disque passe devant l'ombre à cette distance : son halo, animé, y laisse de 19 à 21 (le disque
  // lui-même dépasse 200). Seuil 20 jusqu'au 2026-11-07, trop juste : le test échouait au hasard.
  expect(center).toBeLessThan(30);
  const s = await viewStats(page);
  expect(s.mean).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test('trou noir : étoiles du fond aussi nettes en qualité moyenne qu’en haute (pas lues dans la cubemap)', async ({ page }) => {
  // Grand affichage : pixels plus fins que ceux de la cubemap du ciel (1536 px pour 90° en qualité moyenne).
  await page.setViewportSize({ width: 1600, height: 1000 });
  await open(page);
  const box = (await page.locator('#viewport canvas').first().boundingBox())!;
  // Netteté d'un coin du ciel affiché, loin du disque : part de la lumière qui dépasse les pixels voisins
  // (une étoile fine la concentre sur un pixel, une tache floue l'étale).
  // Lues dans la capture du ciel puis agrandies, les étoiles devenaient de grosses taches floues.
  // Qualité choisie avant d'ouvrir l'onglet, comme au chargement (niveau détecté).
  const sharpness = async (level: string) => {
    await page.click('.modes button[data-type="planet"]');
    await page.click('#settings-btn');
    await page.selectOption('#quality', level);
    await page.keyboard.press('Escape');
    await page.click('.modes button[data-type="blackhole"]');
    await page.waitForTimeout(2000);
    const png = await page.screenshot({ clip: { x: box.x + 20, y: box.y + 60, width: 300, height: 200 } });
    return page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const W = bmp.width, H = bmp.height;
      const ctx = new OffscreenCanvas(W, H).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      const d = ctx.getImageData(0, 0, W, H).data;
      const lum = (x: number, y: number) => { const i = (y * W + x) * 4; return d[i] + d[i + 1] + d[i + 2]; };
      let excess = 0, total = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const n = (lum(x - 1, y) + lum(x + 1, y) + lum(x, y - 1) + lum(x, y + 1)) / 4;
        excess += Math.max(0, lum(x, y) - n);
        total += lum(x, y);
      }
      return excess / total;
    }, png.toString('base64'));
  };
  const high = await sharpness('high');
  const medium = await sharpness('medium');
  await page.click('#settings-btn');
  await page.selectOption('#quality', 'auto');
  expect(high).toBeGreaterThan(0);
  // Mesuré : 0,93 ; 0,47 quand les étoiles venaient de la cubemap.
  expect(medium / high).toBeGreaterThan(0.75);
});

test('trou noir : pas de cercle net au bord de la zone d’intégration des rayons', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="blackhole"]');
  await page.waitForTimeout(800);
  // Au-delà de la sphère d'intégration, la déviation est analytique : si le raccord est juste, déplacer
  // ce bord (rayon 30 → 45) ne change presque rien à l'image. Mesuré : 0,0098 avec l'ancienne répartition
  // de la déviation (cercle visible, signalé par Hugo), 0,0021 après (décalages de quelques centièmes de degré).
  const r = await page.evaluate(() => {
    const v = window.astra.viewer, gl = v.renderer;
    const w = 600, h = 600;
    const RT = v['composer'].renderTarget1.constructor;
    const rt = new RT(w, h, { type: 1015 });
    const cam = v.camera.clone();
    cam.aspect = 1;
    cam.fov = 60;
    cam.updateProjectionMatrix();
    let bh: any = null;
    v.scene.traverse((o: any) => { if (o.material?.uniforms?.uMarchRadius) bh = o; });
    const shot = (R: number) => {
      bh.material.uniforms.uMarchRadius.value = R;
      const buf = new Float32Array(w * h * 4);
      gl.setRenderTarget(rt);
      gl.render(v.scene, cam);
      gl.readRenderTargetPixels(rt, 0, 0, w, h, buf);
      gl.setRenderTarget(null);
      return buf;
    };
    const a = shot(30), b = shot(45);
    rt.dispose();
    // Couronne de 12° à 28° autour du trou noir, qui contient le bord de la sphère (~19°).
    let diff = 0, sum = 0, n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const deg = Math.hypot(x - w / 2, y - h / 2) / (h / 60);
      if (deg < 12 || deg > 28) continue;
      const i = (y * w + x) * 4;
      diff += Math.abs(a[i] + a[i + 1] + a[i + 2] - (b[i] + b[i + 1] + b[i + 2]));
      sum += a[i] + a[i + 1] + a[i + 2];
      n++;
    }
    return { diff: diff / n, mean: sum / n };
  });
  expect(r.mean).toBeGreaterThan(0.001);
  expect(r.diff).toBeLessThan(0.004);
});

test('trou noir : aucune valeur invalide (NaN/Inf) dans le rendu HDR, caméra proche ou lointaine', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="blackhole"]');
  await page.waitForTimeout(800);
  const bad = await page.evaluate(async () => {
    const v = window.astra.viewer;
    const r = v.renderer;
    const w = 320, h = 200;
    // Même classe que les cibles du composer, en flottant 32 bits non multi-échantillonné.
    const RT = v['composer'].renderTarget1.constructor;
    const rt = new RT(w, h, { type: 1015 });
    const buf = new Float32Array(w * h * 4);
    let count = 0;
    for (const outer of [10, 16, 40]) {
      const p = structuredClone(window.astra.state.params);
      p.disk.outer = outer;
      p.jets.enabled = outer === 40;
      // Relief fort du disque (tout le disque, puis une région).
      p.disk.perturbation = outer === 10 ? 0 : 1;
      p.disk.perturbationExtent = outer === 40 ? 0.3 : 1;
      window.astra.setParams(p);
      await new Promise((res) => setTimeout(res, 200));
      for (const cam of [[0, 1.2, 7.1], [0, 0.05, 1.0], [0, 0, 7.6], [3, 4, 2], [0, 12, 0.01]]) {
        v.camera.position.set(...cam);
        v.camera.lookAt(0, 0, 0);
        for (const t of v['tickers']) t(0.016);
        r.setRenderTarget(rt);
        r.render(v.scene, v.camera);
        r.readRenderTargetPixels(rt, 0, 0, w, h, buf);
        r.setRenderTarget(null);
        for (const x of buf) if (!Number.isFinite(x)) count++;
      }
    }
    rt.dispose();
    return count;
  });
  expect(bad).toBe(0);
});

test('astéroïdes : décor vu de l’intérieur, vol sans bord, qualité et export', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="asteroids"]');
  await page.waitForTimeout(800);
  await expect(page.locator('.fly-hint')).toBeVisible();
  expect((await viewStats(page)).std).toBeGreaterThan(5);

  // Vol bien au-delà du bloc : il y a toujours des rochers autour (répétition dans le shader).
  await page.locator('#viewport canvas').click();
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(4000);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
  const travelled = await page.evaluate(() => -window.astra.viewer.camera.position.z);
  const block = await page.evaluate(() => window.astra.editors.asteroids.field.block.size.x);
  expect(travelled).toBeGreaterThan(block);
  expect((await viewStats(page)).std).toBeGreaterThan(5);

  // Champ très dense en qualité basse : moins de rochers affichés, l'export garde tout le bloc.
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.shape = 'field';
    p.space.spacing = 3;
    window.astra.setParams(p);
    window.astra.applyQuality('low');
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.astra.editors.asteroids.field.stats.rocks)).toBeLessThanOrEqual(3001);
  await page.click('#export-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="glb"]')]);
  const buf = await (await import('node:fs/promises')).readFile(await dl.path());
  const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString());
  const total = json.nodes
    .filter((n: any) => n.extensions?.EXT_mesh_gpu_instancing)
    .reduce((s: number, n: any) => s + json.accessors[n.extensions.EXT_mesh_gpu_instancing.attributes.TRANSLATION].count, 0);
  expect(total).toBeGreaterThan(3001);
  await page.evaluate(() => window.astra.applyQuality('auto'));
  // Retour aux planètes : caméra en orbite, plus d'indication de vol.
  await page.click('.modes button[data-type="planet"]');
  await expect(page.locator('.fly-hint')).toBeHidden();
  expect(errors).toEqual([]);
});

test('skybox enregistrée : le fond des autres onglets et les vues reprennent la nouvelle version', async ({ page }) => {
  // Bibliothèque simulée en mémoire : le test ne touche pas aux objets enregistrés.
  const lib: Record<string, { id: string; type: string; name: string; version: number; params: any; createdAt: string; updatedAt: string }> = {};
  let clock = 1;
  await page.route(/\/api\/library\/(planet|star|blackhole|asteroids|skybox)(\/[^/]+)?$/, async (route) => {
    const url = new URL(route.request().url());
    const [, , , type, id] = url.pathname.split('/');
    if (!id) return route.fulfill({ json: Object.values(lib).filter((e) => e.type === type).map((e) => ({ ...e, thumb: null })) });
    const key = `${type}/${id}`;
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      lib[key] = { id, type, name: body.name, version: 1, params: body.params, createdAt: 'x', updatedAt: `t${clock++}` };
      return route.fulfill({ json: lib[key] });
    }
    if (route.request().method() === 'DELETE') {
      delete lib[key];
      return route.fulfill({ json: { ok: true } });
    }
    return lib[key] ? route.fulfill({ json: lib[key] }) : route.fulfill({ status: 404, json: { error: 'Objet introuvable' } });
  });
  await open(page);
  const skyDensity = () => page.evaluate(() => (window.astra.viewer.sky as any).params.stars.density);
  const saveSky = async (density: number) => {
    await page.evaluate((density) => {
      const p = structuredClone(window.astra.state.params);
      p.stars.density = density;
      window.astra.setParams(p);
      window.astra.state.id = 'ciel-1';
      window.astra.state.name = 'Ciel';
    }, density);
    await page.click('#save');
    await expect.poll(() => lib['skybox/ciel-1']?.params.stars.density).toBe(density);
  };

  // Une skybox enregistrée, choisie comme fond des planètes.
  await page.click('.modes button[data-type="skybox"]');
  await saveSky(0.6);
  await page.click('.modes button[data-type="planet"]');
  await expect(page.locator('#background option[value="ciel-1"]')).toHaveCount(1);
  await page.selectOption('#background', 'ciel-1');
  await expect.poll(skyDensity).toBe(0.6);

  // Une vue qui l'utilise comme fond, enregistrée.
  await page.click('.modes button[data-type="view"]');
  const sky = lib['skybox/ciel-1'];
  await page.evaluate(({ params, link }) => {
    const p = structuredClone(window.astra.state.params);
    p.scene.skybox = { name: 'Ciel', params, ...link };
    window.astra.setParams(p);
    window.astra.state.id = 'vue-1';
    window.astra.state.dirty = false;
  }, { params: sky.params, link: linkTo(sky.id, sky.updatedAt, sky.params) });

  // Retouche de la skybox puis enregistrement : le fond des planètes change aussitôt…
  await page.click('.modes button[data-type="skybox"]');
  await saveSky(0.9);
  await page.click('.modes button[data-type="planet"]');
  await expect.poll(skyDensity).toBe(0.9);
  // … et la vue la reprend, sans passer pour « non enregistrée » si elle ne l'était pas.
  await page.click('.modes button[data-type="view"]');
  await expect.poll(() => page.evaluate(() => window.astra.state.params.scene.skybox.params.stars.density)).toBe(0.9);
  await expect.poll(skyDensity).toBe(0.9);
  expect(await page.evaluate(() => window.astra.state.dirty)).toBe(false);

  // Skybox supprimée : retour au fond par défaut.
  await page.click('.modes button[data-type="skybox"]');
  page.once('dialog', (d) => d.accept());
  await page.hover('#library-list li[data-id="ciel-1"]'); // le bouton n'apparaît qu'au survol
  await page.locator('#library-list li[data-id="ciel-1"] .del').click();
  await page.click('.modes button[data-type="planet"]');
  await expect(page.locator('#background')).toHaveValue('');
  await expect.poll(skyDensity).toBe(0.3);
});

test('système d’étoiles : compagnons étoile et trou noir, orbites, ouverture et retour, GLB', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="star"]');
  // Un trou noir déjà affiché dans son onglet doit y revenir après l'édition du compagnon.
  await page.click('.modes button[data-type="blackhole"]');
  await page.fill('#name', 'Mon trou noir');
  await page.click('.modes button[data-type="star"]');
  await page.click('.tabs button[data-tab="manual"]');
  const section = page.locator('details.companions');
  await section.locator('summary').click();
  await section.getByRole('button', { name: '+ Étoile' }).click();
  await section.getByRole('button', { name: '+ Trou noir' }).click();
  await expect(section.locator('.moon-card')).toHaveCount(2);
  await expect(section.locator('summary')).toHaveText('Système (2/2 compagnons)');
  await expect(section.getByRole('button', { name: '+ Étoile' })).toBeDisabled();
  // Rayon (ou taille) + distance, position, inclinaison, vitesse.
  await expect(section.locator('.moon-card').first().locator('input[type=range]')).toHaveCount(5);

  // Les astres tournent : la position du compagnon change avec le temps.
  const where = () => page.evaluate(() => window.astra.editors.star.system.starCompanions[0].object.position.toArray());
  const p0 = await where();
  await page.waitForTimeout(800);
  const p1 = await where();
  expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])).toBeGreaterThan(0.01);
  expect(await page.evaluate(() => window.astra.editors.star.system.hasBlackhole)).toBe(true);

  // Compagnon étoile : il s'ouvre dans l'onglet Étoiles, sans section de compagnons.
  await section.locator('.moon-card').first().getByRole('button', { name: 'Modifier' }).click();
  const dialog = page.locator('dialog.choose');
  await dialog.getByRole('button', { name: 'Modifier sans enregistrer' }).click();
  await expect(page.locator('#moon-banner')).toBeVisible();
  await expect(page.locator('#name')).toHaveValue('Compagnon 1');
  await expect(page.locator('details.companions')).toHaveCount(0);
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.temperature = 3000;
    window.astra.setParams(p);
  });
  await page.locator('#moon-banner button').click();
  await expect(page.locator('#moon-banner')).toBeHidden();
  expect(await page.evaluate(() => window.astra.state.params.companions[0].params.temperature)).toBe(3000);

  // Compagnon trou noir : il s'ouvre dans l'onglet Trous noirs, puis revient à l'étoile.
  await page.locator('details.companions .moon-card').nth(1).getByRole('button', { name: 'Modifier' }).click();
  await dialog.getByRole('button', { name: 'Modifier sans enregistrer' }).click();
  await expect(page.locator('.modes button[data-type="blackhole"]')).toHaveClass(/active/);
  await expect(page.locator('#name')).toHaveValue('Trou noir 2');
  await expect(page.locator('#moon-banner')).toBeVisible();
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.disk.temperature = 9000;
    window.astra.setParams(p);
  });
  // Changer d'onglet rend le compagnon à son étoile.
  await page.click('.modes button[data-type="planet"]');
  await page.click('.modes button[data-type="star"]');
  await expect(page.locator('#moon-banner')).toBeHidden();
  const back = await page.evaluate(() => ({ t: window.astra.state.params.companions[1].params.disk.temperature, dirty: window.astra.state.dirty }));
  expect(back).toEqual({ t: 9000, dirty: true });
  await page.click('.modes button[data-type="blackhole"]');
  await expect(page.locator('#name')).toHaveValue('Mon trou noir');
  await page.click('.modes button[data-type="star"]');

  // GLB : l'étoile compagne est exportée (le trou noir, non).
  await page.click('#export-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="glb-4k"]')]);
  const bytes = await readFile((await dl.path())!);
  expect(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8')).toContain('"compagnon_1"');
  expect(errors).toEqual([]);
});

test('galaxies : chaque forme s’affiche sans erreur, export PNG, galaxie dans une vue', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="galaxy"]');
  await page.waitForTimeout(800);
  await expect(page.locator('#name')).toHaveValue('Nouvelle galaxie');
  const looks: number[] = [];
  for (const shape of ['spiral', 'barred', 'elliptical', 'irregular']) {
    await page.evaluate((shape) => {
      const p = structuredClone(window.astra.state.params);
      p.shape = shape;
      window.astra.setParams(p);
    }, shape);
    await page.waitForTimeout(500);
    const s = await viewStats(page);
    expect(s.mean).toBeGreaterThan(4);
    looks.push(s.mean);
  }
  // Les formes ne se ressemblent pas.
  expect(Math.max(...looks) - Math.min(...looks)).toBeGreaterThan(0.5);
  // Les réglages des bras ne sont proposés qu'aux spirales.
  await page.click('.tabs button[data-tab="manual"]');
  await expect(page.locator('.tab[data-tab="manual"]')).not.toContainText('Bras spiraux');
  await page.click('#export-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="png-1080"]')]);
  expect(dl.suggestedFilename()).toMatch(/\.png$/);

  // Une galaxie placée dans une vue.
  await page.click('.modes button[data-type="view"]');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.scene.elements = [{ type: 'galaxy', name: 'Spirale', params: {}, x: 0.3, y: 0.1, size: 0.5, sourceId: null }];
    window.astra.setParams(p);
  });
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.astra.state.params.scene.elements[0].type)).toBe('galaxy');
  expect((await viewStats(page)).std).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});

test('éruptions : aucune valeur aberrante avec l’anticrénelage (plus de flashs)', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="star"]');
  await page.waitForTimeout(800);
  await page.evaluate(() => window.astra.viewer.camera.position.multiplyScalar(0.55));
  await page.waitForTimeout(300);
  // Rendu flottant avec MSAA (comme l'affichage) : les bords des brins fins extrapolaient leurs valeurs.
  const bad = await page.evaluate(async () => {
    const THREE: any = await import('/node_modules/three/build/three.module.js' as string);
    const v = window.astra.viewer;
    const W = 480, H = 270;
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, samples: 4 });
    const cam = v.camera.clone();
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    const px = new Float32Array(W * H * 4);
    let bad = 0;
    for (let f = 0; f < 60; f++) {
      await new Promise((r) => requestAnimationFrame(r));
      v.renderer.setRenderTarget(rt);
      v.renderer.render(v.scene, cam);
      v.renderer.setRenderTarget(null);
      v.renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
      for (const x of px) if (!(x > -0.5 && x < 200)) bad++;
    }
    rt.dispose();
    return bad;
  });
  expect(bad).toBe(0);
});

test('compagnon resté ouvert, puis onglet Planètes : « Modifier » une lune l’ouvre', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="star"]');
  await page.click('.tabs button[data-tab="manual"]');
  await page.locator('details.companions summary').click();
  await page.locator('details.companions').getByRole('button', { name: '+ Étoile' }).click();
  await page.locator('details.companions .moon-card').first().getByRole('button', { name: 'Modifier' }).click();
  await page.locator('dialog.choose').getByRole('button', { name: 'Modifier sans enregistrer' }).click();
  await expect(page.locator('#moon-banner')).toBeVisible();
  // On part vers les planètes sans revenir : le compagnon est rendu à son étoile.
  await page.click('.modes button[data-type="planet"]');
  expect(await page.evaluate(() => window.astra.childEdit)).toBeNull();
  await page.locator('details.moons summary').click();
  await page.locator('details.moons').getByRole('button', { name: '+ Ajouter une lune' }).click();
  await page.locator('details.moons .moon-card').first().getByRole('button', { name: 'Modifier' }).click();
  await page.locator('dialog.choose').getByRole('button', { name: 'Modifier sans enregistrer' }).click();
  await expect(page.locator('#moon-banner')).toBeVisible();
  await expect(page.locator('#name')).toHaveValue('Lune I');
  // Le compagnon est bien resté dans l'étoile.
  await page.locator('#moon-banner button').click();
  await page.click('.modes button[data-type="star"]');
  expect(await page.evaluate(() => window.astra.state.params.companions.length)).toBe(1);
});

test('trou noir compagnon devant l’étoile : elle est cachée et vue à travers la lentille', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  await page.click('.modes button[data-type="star"]');
  await page.waitForTimeout(500);
  const place = (orbit: number) =>
    page.evaluate((orbit) => {
      const p = structuredClone(window.astra.state.params);
      p.companions = [{ kind: 'blackhole', name: 'TN', distance: 8, orbit, inclination: 0, speed: 0, size: 1.5, params: {} }];
      window.astra.setParams(p);
      window.astra.viewer.camera.position.set(0, 0, 22);
      window.astra.viewer.controls.target.set(0, 0, 0);
      window.astra.viewer.controls.update();
    }, orbit);
  // Sur le calque 1 = derrière le trou noir, hors du rendu normal.
  const mainLayer = () => page.evaluate(() => window.astra.editors.star.system.main.layers.mask);
  await place(-90); // devant la caméra
  await expect.poll(mainLayer).toBe(2);
  // Aligné : le centre de l'image est l'ombre du trou noir (l'étoile forme un anneau autour) ;
  // trou noir derrière : le centre est l'étoile, éblouissante.
  const center = () =>
    page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 300));
      const blob: Blob = await window.astra.viewer.capture(640, 360, 1);
      const c = new OffscreenCanvas(640, 360);
      const ctx = c.getContext('2d')!;
      ctx.drawImage(await createImageBitmap(blob), 0, 0);
      const d = ctx.getImageData(316, 176, 8, 8).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
      return s / 64 / 3;
    });
  const hidden = await center();
  await place(90); // derrière : l'étoile est devant, rendu normal
  await expect.poll(mainLayer).toBe(1);
  expect(hidden).toBeLessThan((await center()) * 0.5);
  expect(errors).toEqual([]);
});

test('trou noir : angle et distance des perturbations affichés seulement pour une région du disque', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="blackhole"]');
  await page.click('.tabs button[data-tab="manual"]');
  // Ligne d'un curseur par son libellé exact (« Perturbations » est aussi dans « Taille des perturbations »).
  const exact = (label: string) => new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`);
  const row = (label: string) => page.locator('label.row').filter({ has: page.locator('.row-label', { hasText: exact(label) }) });
  const angle = row('Angle des perturbations (°)');
  await page.locator('.controls summary', { hasText: "Disque d'accrétion" }).click(); // rubrique repliée par défaut
  const setNumber = async (label: string, v: string) => {
    const input = row(label).locator('input[type="number"]');
    await input.fill(v);
    await input.press('Enter');
  };
  // Disque lisse, puis perturbé sur tout le disque : pas de région à placer.
  await expect(angle).toHaveCount(0);
  await setNumber('Perturbations', '0.7');
  await expect(angle).toHaveCount(0);
  // Étendue réduite : la région se place par l'angle et la distance.
  await setNumber('Étendue des perturbations', '0.3');
  await expect(angle).toHaveCount(1);
  await expect(row('Distance des perturbations')).toHaveCount(1);
  expect(await page.evaluate(() => window.astra.state.params.disk.perturbationExtent)).toBe(0.3);
  await setNumber('Étendue des perturbations', '1');
  await expect(angle).toHaveCount(0);
});
