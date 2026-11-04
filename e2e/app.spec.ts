import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { linkTo } from '../shared/link';

declare global {
  interface Window {
    astra: any;
  }
}

/** Capture la vue en petit et renvoie la luminance moyenne et son écart-type (0..255). */
async function viewStats(page: Page) {
  return page.evaluate(async () => {
    const blob: Blob = await window.astra.viewer.capture(96, 96, 1);
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(96, 96);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, 96, 96).data;
    let sum = 0, sq = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      sum += l;
      sq += l * l;
    }
    const n = d.length / 4;
    const mean = sum / n;
    return { mean, std: Math.sqrt(sq / n - mean * mean) };
  });
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

/** Ouvre l'application. L'état de l'IA est simulé (disponible) : les tests ne dépendent pas d'Ollama. */
async function open(page: Page, { mockLlm = true } = {}) {
  if (mockLlm) {
    await page.route('**/api/llm/status', (r) =>
      r.fulfill({ json: { providers: [{ id: 'ollama', label: 'Ollama (local)', available: true, models: ['qwen3:8b'], defaultModel: 'qwen3:8b' }] } }),
    );
  }
  await page.goto('/');
  await page.waitForFunction(() => window.astra?.state);
  await page.waitForTimeout(800);
}

test('la planète par défaut s’affiche sans erreur', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  const s = await viewStats(page);
  expect(s.mean).toBeGreaterThan(10);
  expect(s.std).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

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

test('exports de planète : PNG et GLB téléchargés', async ({ page }) => {
  await open(page);
  for (const [id, ext] of [['png-1080', '.png'], ['glb-4k', '.glb']]) {
    await page.click('#export-btn');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-export="${id}"]`)]);
    expect(dl.suggestedFilename()).toMatch(new RegExp(`\\${ext}$`));
  }
});

test('mise en page mobile : le bouton Modifier est visible', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await open(page);
  await page.locator('#edit').scrollIntoViewIfNeeded();
  await expect(page.locator('#edit')).toBeVisible();
  await page.close();
});

test('la langue suit le système et peut être changée', async ({ browser }) => {
  const page = await browser.newPage({ locale: 'en-US' });
  await open(page);
  await expect(page.locator('#save')).toHaveText('Save');
  await expect(page.locator('#name')).toHaveValue('New planet');
  await page.click('.tabs button[data-tab="manual"]');
  const sections = page.locator('.controls details:not(.controls-category) > summary');
  await expect(page.locator('.controls-category > summary').first()).toHaveText('Surface');
  await expect(sections.nth(1)).toHaveText('Terrain');
  await page.click('#settings-btn'); // langue et qualité sont dans le menu Paramètres
  await page.selectOption('#language', 'fr');
  await expect(page.locator('#save')).toHaveText('Enregistrer');
  await expect(page.locator('#name')).toHaveValue('Nouvelle planète');
  await expect(sections.nth(1)).toHaveText('Relief');
  // Les grandes catégories se replient.
  const surface = page.locator('.controls-category > summary', { hasText: 'Surface' });
  await surface.click();
  await expect(page.locator('.controls summary', { hasText: /^Relief$/ })).toBeHidden();
  await surface.click();
  await expect(page.locator('.controls summary', { hasText: /^Relief$/ })).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  await expect(page.locator('#save')).toHaveText('Enregistrer');
  await page.close();
});

test('import d’une fiche JSON exportée : bascule sur le bon type', async ({ page }) => {
  await open(page);
  const sheet = { type: 'star', name: 'Bételgeuse', version: 1, params: { temperature: 3500, radiusSolar: 800 } };
  await page.setInputFiles('#import-file', { name: 'betelgeuse.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sheet)) });
  await expect(page.locator('.modes button[data-type="star"]')).toHaveClass(/active/);
  await expect(page.locator('#name')).toHaveValue('Bételgeuse');
  expect(await page.evaluate(() => window.astra.state.params.temperature)).toBe(3500);
  await page.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('pas du json') });
  await expect(page.locator('#toast')).toContainText('Import impossible');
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
  expect(center).toBeLessThan(20);
  const s = await viewStats(page);
  expect(s.mean).toBeGreaterThan(5);
  expect(errors).toEqual([]);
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
      proto.getExtension = function (name: string) {
        return name === 'WEBGL_debug_renderer_info' ? null : getExtension.call(this, name);
      };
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

test('prompt : Entrée valide, Maj+Entrée va à la ligne', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/llm/generate', (route) => {
    calls++;
    route.fulfill({ json: { name: 'Test', params: {} } });
  });
  await open(page);
  const prompt = page.locator('#prompt');
  await prompt.fill('');
  await prompt.pressSequentially('ligne 1');
  await prompt.press('Shift+Enter');
  await prompt.pressSequentially('ligne 2');
  await expect(prompt).toHaveValue('ligne 1\nligne 2');
  expect(calls).toBe(0);
  await prompt.press('Enter');
  await expect.poll(() => calls).toBe(1);
  await expect(prompt).toHaveValue('');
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

test('bouton aléatoire : un nouvel objet dans chaque onglet, absent des vues', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  for (const type of ['planet', 'star', 'blackhole', 'asteroids', 'skybox']) {
    await page.click(`.modes button[data-type="${type}"]`);
    await expect(page.locator('#randomize')).toBeVisible();
    const before = await page.evaluate(() => JSON.stringify(window.astra.state.params));
    await page.evaluate(() => { window.astra.state.id = 'objet-enregistre'; window.astra.state.dirty = false; });
    await page.click('#randomize');
    await page.waitForTimeout(300);
    // Nouvel objet : il ne doit pas remplacer celui de la bibliothèque à l'enregistrement.
    expect(await page.evaluate(() => window.astra.state.id), type).toBeNull();
    const after = await page.evaluate(() => JSON.stringify(window.astra.state.params));
    expect(after, type).not.toBe(before);
    await expect(page.locator('#dirty')).toHaveClass(/on/);
  }
  await page.click('.modes button[data-type="view"]');
  await expect(page.locator('#randomize')).toBeHidden();
  expect(errors).toEqual([]);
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

test('sans IA : encart explicatif, installation du modèle, bascule vers les réglages', async ({ page }) => {
  let status: object = { providers: [{ id: 'ollama', label: 'Ollama (local)', available: false, models: [], defaultModel: null, reason: 'offline', error: 'fetch failed' }] };
  await page.route('**/api/llm/status', (r) => r.fulfill({ json: status }));
  // Aucune clé, quelle que soit la machine (une clé dans le .env remplacerait le champ de saisie).
  await page.route('**/api/settings/keys', (r) => r.fulfill({ json: { claude: { source: null, hint: null }, openai: { source: null, hint: null } } }));
  await page.route('**/api/llm/pull', (r) =>
    r.fulfill({ contentType: 'application/x-ndjson', body: ['{"status":"pulling","total":100,"completed":40}', '{"status":"success"}', ''].join('\n') }),
  );
  await open(page, { mockLlm: false });
  const box = page.locator('#ai-setup');
  await expect(box).toBeVisible();
  await expect(page.locator('#prompt')).toBeHidden();
  await expect(box.getByRole('link', { name: 'Télécharger Ollama' })).toHaveAttribute('href', 'https://ollama.com/download');
  await expect(box).toContainText('Claude ou ChatGPT, payants');
  // « Utiliser Claude » mène à son onglet (saisie de la clé), puis retour à l'IA locale.
  await box.getByRole('button', { name: 'Utiliser Claude' }).click();
  await expect(page.locator('#ai-source-tabs button.active')).toHaveText('Claude');
  await expect(page.locator('#ai-key input[type=password]')).toBeVisible();
  await expect(box).toBeHidden();
  await page.click('#ai-source-tabs button[data-source="ollama"]');
  await expect(box).toBeVisible();

  // Ollama lancé sans modèle : installation en un clic, puis le prompt revient.
  status = { providers: [{ id: 'ollama', label: 'Ollama (local)', available: false, models: [], defaultModel: null, reason: 'noModel', install: { model: 'qwen3:8b', sizeGb: 5.2 } }] };
  await box.getByRole('button', { name: 'Réessayer' }).click();
  const install = box.getByRole('button', { name: /Installer qwen3:8b/ });
  await expect(install).toBeVisible();
  status = { providers: [{ id: 'ollama', label: 'Ollama (local)', available: true, models: ['qwen3:8b'], defaultModel: 'qwen3:8b' }] };
  await install.click();
  await expect(box).toBeHidden();
  await expect(page.locator('#prompt')).toBeVisible();
  await expect(page.locator('#edit')).toBeEnabled();

  // Serveur injoignable : « Ouvrir les réglages » mène aux curseurs.
  await page.route('**/api/llm/status', (r) => r.fulfill({ status: 502, body: '' }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.reload();
  await expect(box).toContainText('ne répond pas');
  await box.getByRole('button', { name: 'Ouvrir les réglages' }).click();
  await expect(page.locator('.tab[data-tab="manual"]')).toBeVisible();
});

test('démo sans invitation : écran d’accueil, rien d’autre n’est chargé', async ({ page }) => {
  await page.route('**/api/session', (r) => r.fulfill({ json: { demo: true } }));
  const calls: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/') && !req.url().endsWith('/api/session')) calls.push(req.url());
  });
  await page.goto('/?invite=expired');
  const gate = page.locator('#demo-gate');
  await expect(gate).toBeVisible();
  await expect(gate).toContainText('Votre invitation a expiré');
  // Le motif est retiré de l'adresse (un rechargement montre l'accueil général).
  await expect(page).toHaveURL(/\/$/);
  await page.waitForTimeout(500);
  expect(calls).toEqual([]);
});

test('démo avec invitation : prompts restants, quota atteint expliqué, pas d’installation', async ({ page }) => {
  let used = 59;
  await page.route('**/api/session', (r) =>
    r.fulfill({ json: { demo: true, guest: { name: 'Alice', expiresAt: '2026-11-03T12:00:00Z', prompts: { used, limit: 60 } } } }),
  );
  await page.route('**/api/llm/generate', (r) => {
    used = 60;
    return r.fulfill({ status: 429, json: { error: 'Quota', code: 'quota' } });
  });
  await open(page);
  const badge = page.locator('#demo-badge');
  await expect(badge).toHaveText('Démo · prompts : 1');
  // En démo, seule l'IA de l'hôte : pas d'onglets Claude / ChatGPT.
  await expect(page.locator('#ai-source-tabs')).toBeHidden();
  await expect(badge).toHaveAttribute('title', /Alice/);
  await page.fill('#prompt', 'une planète rouge');
  await page.click('#edit');
  await expect(page.locator('#history li.err')).toContainText('tous vos prompts pour aujourd’hui');
  await expect(badge).toHaveText('Démo · prompts : 0');
  await expect(badge).toHaveClass(/empty/);

  // IA de l'hôte arrêtée : pas de bouton d'installation, juste l'explication.
  await page.route('**/api/llm/status', (r) =>
    r.fulfill({ json: { providers: [{ id: 'ollama', label: 'Ollama (local)', available: false, models: [], defaultModel: null, reason: 'offline' }] } }),
  );
  await page.reload();
  const box = page.locator('#ai-setup');
  await expect(box).toContainText('IA de cette démo est momentanément indisponible');
  await expect(box.getByRole('link', { name: 'Télécharger Ollama' })).toHaveCount(0);
});

test('source de l’IA : Local, Claude ou ChatGPT, une seule à la fois', async ({ page }) => {
  let claude = { source: null as string | null, hint: null as string | null };
  await page.route('**/api/llm/status', (r) =>
    r.fulfill({
      json: {
        providers: [
          { id: 'ollama', label: 'Ollama (local)', available: true, models: ['qwen3:8b'], defaultModel: 'qwen3:8b' },
          claude.source
            ? { id: 'claude', label: 'Claude (Anthropic)', available: true, models: ['claude-opus-5-5', 'claude-haiku-5-5'], defaultModel: 'claude-opus-5-5' }
            : { id: 'claude', label: 'Claude (Anthropic)', available: false, models: [], defaultModel: null, reason: 'noKey' },
          { id: 'openai', label: 'ChatGPT (OpenAI)', available: false, models: [], defaultModel: null, reason: 'noKey' },
        ],
      },
    }),
  );
  await page.route('**/api/settings/keys', (r) => r.fulfill({ json: { claude, openai: { source: 'env', hint: '…ABCD' } } }));
  const sentKeys: string[] = [];
  await page.route('**/api/settings/keys/claude', (r) => {
    const key = r.request().postDataJSON().key as string;
    sentKeys.push(key);
    if (!key.endsWith('WXYZ')) return r.fulfill({ status: 502, json: { error: 'Claude : invalid x-api-key', code: 'providerAuth' } });
    claude = { source: 'app', hint: '…WXYZ' };
    return r.fulfill({ json: claude });
  });
  const bodies: any[] = [];
  await page.route('**/api/llm/generate', (r) => {
    const body = r.request().postDataJSON();
    bodies.push(body);
    return r.fulfill({ json: { name: 'Héliodore', params: body.current.params } });
  });
  await open(page, { mockLlm: false });
  const options = () => page.$$eval('#model option', (os) => os.map((o) => (o as HTMLOptionElement).value));

  // Local par défaut : seulement les modèles d'Ollama, pas de champ de clé.
  await expect(page.locator('#ai-source-tabs button.active')).toHaveText('Local');
  expect(await options()).toEqual(['ollama:qwen3:8b']);
  await expect(page.locator('#ai-key')).toBeHidden();
  await expect(page.locator('#ai-note')).toContainText('gratuite');

  // Claude sans clé : le champ de la clé à la place du prompt.
  await page.click('#ai-source-tabs button[data-source="claude"]');
  await expect(page.locator('#ai-key input[type=password]')).toBeVisible();
  await expect(page.locator('#prompt')).toBeHidden();
  await expect(page.locator('#edit')).toBeDisabled();
  const input = page.locator('#ai-key input[type=password]');
  await input.fill('sk-ant-mauvaise-cle-0000');
  await page.locator('#ai-key').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('#ai-key .key-message')).toContainText('Clé d’API refusée');
  await input.fill('sk-ant-bonne-cle-1234-WXYZ');
  await input.press('Enter');
  await expect(page.locator('#ai-key .key-state')).toHaveText('Clé enregistrée (…WXYZ)');
  expect(sentKeys).toHaveLength(2);

  // Claude avec clé : seulement ses modèles, prompt envoyé à Claude.
  expect(await options()).toEqual(['claude:claude-opus-5-5', 'claude:claude-haiku-5-5']);
  await expect(page.locator('#ai-note')).toContainText('facturé par Anthropic');
  await page.selectOption('#model', 'claude:claude-haiku-5-5');
  await page.fill('#prompt', 'une planète dorée');
  await page.click('#edit');
  await expect(page.locator('#history li').first()).toContainText('Héliodore');
  expect(bodies.at(-1)).toMatchObject({ provider: 'claude', model: 'claude-haiku-5-5' });

  // ChatGPT avec une clé fixée dans .env : pas de champ, juste l'état.
  await page.click('#ai-source-tabs button[data-source="openai"]');
  await expect(page.locator('#ai-key .key-state')).toHaveText('Clé fixée dans le fichier .env (…ABCD)');
  await expect(page.locator('#ai-key input')).toHaveCount(0);

  // Le choix est mémorisé, ainsi que le modèle de chaque source.
  await page.click('#ai-source-tabs button[data-source="claude"]');
  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  await expect(page.locator('#ai-source-tabs button.active')).toHaveText('Claude');
  await expect(page.locator('#model')).toHaveValue('claude:claude-haiku-5-5');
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
  await page.click('#save');
  await expect(page.locator('#moon-banner')).toBeHidden();
  await expect.poll(() => saved.length).toBe(2);

  await page.click('#export-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="glb-4k"]')]);
  const bytes = await readFile((await dl.path())!);
  const json = bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8');
  expect(json).toContain('"lune_1"');
  expect(json).toContain('"lune_2"');
  expect(errors).toEqual([]);
});

test('dé : pas d’avertissement entre deux tirages, seulement après une retouche', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    d.dismiss();
  });
  await open(page);
  const seed = () => page.evaluate(() => window.astra.state.params.seed);
  await page.click('#randomize');
  const first = await seed();
  await page.click('#randomize');
  await page.click('#randomize');
  expect(dialogs).toBe(0);
  expect(await seed()).not.toBe(first);
  // Une retouche (curseur) : le tirage suivant demande confirmation (refusée ici : rien ne change).
  await page.click('.tabs button[data-tab="manual"]');
  const range = page.locator('.controls details').first().locator('input[type=range]').nth(1);
  await range.fill('20000');
  await range.dispatchEvent('change');
  const kept = await seed();
  await page.click('#randomize');
  expect(dialogs).toBe(1);
  expect(await seed()).toBe(kept);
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

test('dossier des créations : affiché sous la bibliothèque, changé avec ou sans déplacement', async ({ page }) => {
  // Tout est simulé : le test ne touche jamais au vrai réglage ni aux vraies créations.
  const DEFAULT = String.raw`C:\Users\hugo\Documents\AstraViewer\library`;
  const CHOSEN = String.raw`D:\Films\Surfer\Décors`;
  let folder = { path: DEFAULT, isDefault: true, objects: 3, canPick: true };
  const puts: any[] = [];
  let pickTitle = '';
  await page.route('**/api/settings/library', (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: folder });
    const body = r.request().postDataJSON();
    puts.push(body);
    folder = body.path ? { path: body.path, isDefault: false, objects: 3, canPick: true } : { ...folder, path: DEFAULT, isDefault: true };
    return r.fulfill({ json: { moved: body.move ? 3 : 0, kept: body.move ? 1 : 0, folder } });
  });
  await page.route('**/api/settings/library/pick', (r) => {
    pickTitle = r.request().postDataJSON().title;
    return r.fulfill({ json: { path: CHOSEN } });
  });
  await open(page);
  const panel = page.locator('#library-folder');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.lf-path')).toHaveText(String.raw`…\AstraViewer\library`);
  await expect(panel.locator('.lf-path')).toHaveAttribute('title', DEFAULT);
  await expect(panel.locator('.lf-reset')).toHaveCount(0);

  // Changer : boîte de Windows (simulée), puis question sur les créations actuelles.
  await panel.locator('.lf-change').click();
  await expect(page.locator('dialog.choose')).toContainText('3');
  expect(pickTitle).toContain('AstraViewer');
  await page.click('dialog.choose button[data-choice="move"]');
  await expect(page.locator('#toast')).toContainText(CHOSEN);
  expect(puts).toEqual([{ path: CHOSEN, move: true }]);
  await expect(page.locator('#toast')).toContainText('1 existaient déjà');
  await expect(panel.locator('.lf-path')).toHaveText(String.raw`…\Surfer\Décors`);

  // Retour au dossier par défaut sans déplacer ; Annuler ne change rien.
  await panel.locator('.lf-reset').click();
  await page.click('dialog.choose button[data-choice="cancel"]');
  expect(puts).toHaveLength(1);
  await panel.locator('.lf-reset').click();
  await page.click('dialog.choose button[data-choice="leave"]');
  await expect(panel.locator('.lf-path')).toHaveText(String.raw`…\AstraViewer\library`);
  expect(puts[1]).toEqual({ path: null, move: false });
  await page.screenshot({ path: 'test-results/library-folder.png' });
});

test('paramètres : langue, qualité et thème dans un menu ; thème clair mémorisé', async ({ page }) => {
  const errors = collectErrors(page);
  await open(page);
  const menu = page.locator('#settings-menu');
  await expect(menu).toBeHidden();
  await expect(page.locator('#language')).toBeHidden();
  await page.click('#settings-btn');
  await expect(menu).toBeVisible();
  await expect(page.locator('#settings-btn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#language')).toBeVisible();
  await expect(page.locator('#quality')).toBeVisible();
  await expect(page.locator('#theme button')).toHaveText(['Sombre', 'Clair', 'Système']);
  // Mises à jour : seulement dans l'application de bureau.
  await expect(page.locator('#updates')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

  await page.click('#theme button[data-theme="light"]');
  await expect(menu).toBeVisible(); // un clic dans le menu ne le ferme pas
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('.topbar')!).backgroundColor);
  expect(await bg()).toBe('rgb(255, 255, 255)');
  await page.screenshot({ path: 'test-results/theme-light.png' });

  // Échap ferme le menu ; le thème est gardé au rechargement.
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');

  // Système : suit le réglage du système.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('#settings-btn');
  await page.click('#theme button[data-theme="system"]');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
  await page.click('#theme button[data-theme="dark"]');
  expect(errors).toEqual([]);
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

test('bibliothèque : recherche par nom et suppression de plusieurs objets d’un coup', async ({ page }) => {
  const errors = collectErrors(page);
  // Bibliothèque simulée (jamais celle de l'utilisateur).
  const lib = new Map(['Géante violette', 'Lune grise', 'Lune rousse', 'Planète océan', 'Désert'].map((name, i) => [`p${i}`, name]));
  const deleted: string[] = [];
  await page.route(/\/api\/library\/planet(\/[^/]+)?$/, (route) => {
    const id = route.request().url().match(/\/api\/library\/planet\/([^/?]+)/)?.[1];
    if (route.request().method() === 'DELETE' && id) {
      lib.delete(id);
      deleted.push(id);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: [...lib].map(([id, name]) => ({ id, type: 'planet', name, updatedAt: 'x', thumb: null })) });
  });
  await open(page);
  const items = page.locator('#library-list li:not(.empty)');
  await expect(items).toHaveCount(5);

  // Recherche : accents ignorés, partie du nom.
  await page.fill('#library-search', 'lune');
  await expect(items).toHaveCount(2);
  await page.fill('#library-search', 'OCEAN');
  await expect(items.locator('.lib-name')).toHaveText(['Planète océan']);
  await page.fill('#library-search', 'xyz');
  await expect(page.locator('#library-list .empty')).toHaveText('Aucun objet ne correspond.');

  // Sélection : « Tout » ne prend que les objets affichés par la recherche.
  await page.fill('#library-search', 'lune');
  await page.click('#library-select');
  await expect(page.locator('#library-selection')).toBeVisible();
  await expect(page.locator('#library-delete')).toBeDisabled();
  await page.click('#library-all');
  await expect(page.locator('#library-count')).toHaveText('2 coché(s)');
  // En sélection, un clic coche sans ouvrir l'objet.
  await items.first().click();
  await expect(page.locator('#library-count')).toHaveText('1 coché(s)');
  await items.first().click();
  page.once('dialog', (d) => d.accept());
  await page.click('#library-delete');
  await expect.poll(() => deleted.sort()).toEqual(['p1', 'p2']);
  await expect(page.locator('#library-selection')).toBeHidden();

  // Maj+clic : une plage.
  await page.fill('#library-search', '');
  await expect(items).toHaveCount(3);
  await page.click('#library-select');
  await items.nth(0).click();
  await items.nth(2).click({ modifiers: ['Shift'] });
  await expect(page.locator('#library-count')).toHaveText('3 coché(s)');
  // Annuler : rien n'est supprimé, un clic rouvre normalement les objets.
  await page.click('#library-select');
  await expect(page.locator('#library-selection')).toBeHidden();
  expect(deleted).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('enregistrer une copie : nouvel objet sous un autre nom, l’original n’est pas touché', async ({ page }) => {
  const errors = collectErrors(page);
  // Bibliothèque simulée (jamais celle de l'utilisateur).
  const original = { id: 'terre-ab12', type: 'planet', name: 'Terre', version: 5, params: { ocean: { level: 0.2 } }, createdAt: 'a', updatedAt: 'b' };
  const puts: { id: string; name: string; params: any }[] = [];
  await page.route(/\/api\/library\/planet(\/[^/]+)?$/, (route) => {
    const req = route.request();
    const id = req.url().match(/\/api\/library\/planet\/([^/?]+)/)?.[1];
    if (req.method() === 'PUT' && id) {
      const body = req.postDataJSON();
      puts.push({ id, name: body.name, params: body.params });
      return route.fulfill({ json: { ...original, id, name: body.name, params: body.params } });
    }
    if (id) return route.fulfill({ json: original });
    return route.fulfill({ json: [{ id: original.id, type: 'planet', name: 'Terre', updatedAt: 'b', thumb: null }, ...puts.map((p) => ({ id: p.id, type: 'planet', name: p.name, updatedAt: 'c', thumb: null }))] });
  });
  await open(page);
  await page.locator('#library-list li', { hasText: 'Terre' }).click();
  await expect(page.locator('#name')).toHaveValue('Terre');
  // Retouche, puis « Enregistrer une copie… ».
  await page.evaluate(() => {
    const p = structuredClone(window.astra.state.params);
    p.ocean.level = 0.7;
    window.astra.setParams(p);
  });
  await page.click('#save-more');
  await page.click('#save-copy');
  const dialog = page.locator('dialog.choose');
  await expect(dialog.locator('input')).toHaveValue('Terre (copie)');
  await dialog.locator('input').fill('Terre océanique');
  await dialog.getByRole('button', { name: 'Enregistrer la copie' }).click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0].id).not.toBe(original.id);
  expect(puts[0].name).toBe('Terre océanique');
  expect(puts[0].params.ocean.level).toBe(0.7);
  await expect(page.locator('#name')).toHaveValue('Terre océanique');
  expect(await page.evaluate(() => window.astra.state.id)).toBe(puts[0].id);
  // Annuler la boîte (Ctrl+Maj+S) : rien n'est enregistré.
  await page.keyboard.press('Control+Shift+S');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await page.waitForTimeout(300);
  expect(puts).toHaveLength(1);
  expect(errors).toEqual([]);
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

test('service en ligne : connexion par code, jeton envoyé au serveur, IA fournie et quotas, déconnexion', async ({ page }) => {
  // Comptes simulés : ni Supabase ni e-mail réels. Connecté, la session porte les quotas du compte.
  const quota = { prompts: { used: 3, limit: 10 }, items: { used: 4, limit: 50 } };
  await page.route('**/api/session', (r) =>
    r.fulfill({
      json: {
        demo: false,
        accounts: { url: 'https://exemple.supabase.co', publishableKey: 'sb_publishable_test' },
        ...(r.request().headers().authorization ? { user: { email: 'hugo@exemple.fr' }, quota } : {}),
      },
    }),
  );
  // Le serveur ne montre que l'IA fournie.
  await page.route('**/api/llm/status', (r) =>
    r.fulfill({ json: { providers: [{ id: 'claude', label: 'Claude (Anthropic)', available: true, models: ['claude-haiku-5-5'], defaultModel: 'claude-haiku-5-5' }] } }),
  );
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'hugo@exemple.fr', user_metadata: { locale: 'fr' }, app_metadata: {} };
  const token = `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp })}.signature`;
  let otp: { email?: string; data?: { locale?: string } } = {};
  await page.route('https://exemple.supabase.co/auth/v1/otp**', async (r) => {
    otp = r.request().postDataJSON();
    await r.fulfill({ json: {} });
  });
  await page.route('https://exemple.supabase.co/auth/v1/verify**', (r) => {
    const { token: code } = r.request().postDataJSON();
    if (code !== '654043') return r.fulfill({ status: 403, json: { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' } });
    return r.fulfill({ json: { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'rafraichir', user } });
  });
  await page.route('https://exemple.supabase.co/auth/v1/user**', (r) => r.fulfill({ json: user }));
  await page.route('https://exemple.supabase.co/auth/v1/logout**', (r) => r.fulfill({ status: 204, body: '' }));
  const auth: (string | null)[] = [];
  const calls: string[] = [];
  page.on('request', (req) => {
    if (!req.url().includes('/api/') || req.url().endsWith('/api/session')) return;
    calls.push(req.url());
    auth.push(req.headers().authorization ?? null);
  });
  // Bibliothèque simulée : rien n'est lu ni écrit chez Hugo.
  await page.route('**/api/library/**', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.abort()));

  await page.goto('/');
  const gate = page.locator('#sign-in');
  await expect(gate).toBeVisible();
  await page.waitForTimeout(300);
  // Avant la connexion, rien d'autre n'est chargé.
  expect(calls).toEqual([]);

  await page.fill('#sign-in-address', 'hugo@exemple.fr');
  await page.click('#sign-in-email button');
  await expect(page.locator('#sign-in-sent')).toContainText('hugo@exemple.fr');
  // La langue de l'interface part avec la demande (langue de l'e-mail d'un nouveau compte).
  expect(otp).toMatchObject({ email: 'hugo@exemple.fr', data: { locale: 'fr' } });
  await expect(page.locator('#sign-in-resend')).toBeDisabled();

  await page.fill('#sign-in-token', '111111');
  await page.click('#sign-in-code button.primary');
  await expect(page.locator('#sign-in-error')).toHaveText('Code incorrect ou expiré.');

  await page.fill('#sign-in-token', '654 043');
  await page.click('#sign-in-code button.primary');
  await expect(gate).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#library-list')).toBeVisible();
  // Chaque appel à l'API porte le jeton de la session.
  await expect.poll(() => auth.length).toBeGreaterThan(0);
  expect(new Set(auth)).toEqual(new Set([`Bearer ${token}`]));
  // Pas de dossier des créations dans le service en ligne.
  expect(calls.some((u) => u.includes('/api/settings/library'))).toBe(false);
  // IA fournie : ni onglets de source ni clé à saisir, prompts restants dans l'en-tête.
  await expect(page.locator('#demo-badge')).toHaveText('Prompts : 7');
  await expect(page.locator('#demo-badge')).toHaveAttribute('title', /Créations enregistrées : 4 sur 50/);
  await expect(page.locator('#ai-source-tabs')).toBeHidden();
  await expect(page.locator('#ai-key')).toBeHidden();
  await expect(page.locator('#ai-note')).toHaveText('IA fournie par AstraViewer (Claude, d’Anthropic).');
  await expect(page.locator('#prompt')).toBeVisible();
  await expect(page.locator('#model')).toHaveValue('claude:claude-haiku-5-5');
  expect(calls.some((u) => u.includes('/api/settings/keys'))).toBe(false);

  await page.click('#settings-btn');
  await expect(page.locator('#account-setting')).toContainText('hugo@exemple.fr');
  await page.click('#sign-out');
  await expect(gate).toBeVisible({ timeout: 30000 });
});
