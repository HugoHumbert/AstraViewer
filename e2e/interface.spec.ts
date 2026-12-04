// Interface : mobile, langue, import, prompt, dé, dossier, Paramètres, bibliothèque, copie.
import { expect, test } from '@playwright/test';
import { collectErrors, open, showPrompt } from './helpers';

test('mise en page mobile : le bouton Modifier est visible', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await open(page);
  await showPrompt(page);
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
  await page.keyboard.press('Escape'); // menu fermé : il couvre le haut du panneau de réglages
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

test('prompt : Entrée valide, Maj+Entrée va à la ligne', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/llm/generate', (route) => {
    calls++;
    route.fulfill({ json: { name: 'Test', params: {} } });
  });
  await open(page);
  await showPrompt(page);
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

test('nouvelle version en ligne : bandeau « Recharger », jamais de rechargement forcé', async ({ page }) => {
  let build = '';
  await page.route('**/version.json', (r) => r.fulfill({ json: { build } }));
  await open(page);
  // Même version que l'interface : rien.
  build = await page.evaluate(() => window.astra.build);
  await page.evaluate(() => window.astra.checkForUpdate());
  await expect(page.locator('#update-banner')).toBeHidden();
  // Nouvelle version : bandeau, la page reste telle quelle.
  build = '9.9.9-nouvelle';
  await page.evaluate(() => window.astra.checkForUpdate());
  const banner = page.locator('#update-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Une nouvelle version d’AstraViewer est disponible.');
  await page.screenshot({ path: 'test-results/update-banner.png' });
  await banner.getByRole('button', { name: 'Plus tard' }).click();
  await expect(banner).toBeHidden();
  await page.evaluate(() => window.astra.checkForUpdate());
  await expect(banner).toBeHidden();
});

test('taille réelle : un « ? » donne l’aide au survol et l’affiche d’un clic, sans toucher au curseur', async ({ page }) => {
  await open(page);
  await page.click('.modes button[data-type="blackhole"]');
  await page.click('.tabs button[data-tab="manual"]');
  const row = page.locator('label.row', { hasText: 'Masse' });
  const mark = row.locator('.help-mark');
  await expect(mark).toHaveAttribute('title', /à côté d’autres objets/);
  const note = page.locator('.row-note', { hasText: 'à côté d’autres objets' });
  await expect(note).toBeHidden();
  const before = await page.evaluate(() => window.astra.state.params.massLog10);
  await mark.click();
  await expect(note).toBeVisible();
  await mark.click();
  await expect(note).toBeHidden();
  expect(await page.evaluate(() => window.astra.state.params.massLog10)).toBe(before);
  // La masse se lit en soleils, en puissance de dix au-delà de 1000.
  await expect(row.locator('.row-readout')).toHaveText('10 sol');
  await row.locator('input[type="number"]').fill('6.6');
  await row.locator('input[type="number"]').press('Enter');
  await expect(row.locator('.row-readout')).toHaveText('4 × 10⁶ sol');
  // Les quatre tailles réelles en ont un.
  for (const type of ['planet', 'star', 'galaxy']) {
    await page.click(`.modes button[data-type="${type}"]`);
    await page.click('.tabs button[data-tab="manual"]');
    await expect(page.locator('.help-mark').first()).toBeVisible();
  }
});

test('annuler / rétablir et avant / après : curseurs, prompts, dé', async ({ page }) => {
  const errors = collectErrors(page);
  const contexts: string[][] = [];
  await page.route('**/api/llm/generate', (route) => {
    const req = route.request().postDataJSON();
    contexts.push(req.history);
    route.fulfill({ json: { name: 'Géante', params: { ...req.current.params, seed: 4242 } } });
  });
  await open(page);
  await showPrompt(page);
  const params = () => page.evaluate(() => JSON.stringify(window.astra.state.params));
  const seed = () => page.evaluate(() => window.astra.state.params.seed);
  const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(page.locator('#undo')).toBeDisabled();
  await expect(page.locator('#compare')).toBeDisabled();

  // Curseur relâché : une étape ; Ctrl+Z et Ctrl+Maj+Z, curseur compris.
  const start = await params();
  await page.click('.tabs button[data-tab="manual"]');
  const range = page.locator('.controls details').first().locator('input[type=range]').nth(1);
  await range.fill('20000');
  await range.dispatchEvent('change');
  const moved = await params();
  expect(moved).not.toBe(start);
  await expect(page.locator('#undo')).toBeEnabled();
  await page.keyboard.press('Control+z');
  expect(await params()).toBe(start);
  await expect(page.locator('#dirty')).not.toHaveClass(/on/);
  await expect(page.locator('#redo')).toBeEnabled();
  await page.keyboard.press('Control+Shift+z');
  expect(await params()).toBe(moved);
  await expect(range).toHaveValue('20000');

  // Un prompt : étape à lui, comparaison maintenue (touche C, puis bouton).
  await page.click('.tabs button[data-tab="prompt"]');
  await page.fill('#prompt', 'plus grande');
  await page.press('#prompt', 'Enter');
  await expect(page.locator('#history li')).toHaveCount(1);
  expect(await seed()).toBe(4242);
  // Un clic sur le prompt de l'historique le remet dans le champ (relancé par Entrée, sans copier-coller).
  await expect(page.locator('#prompt')).toHaveValue('');
  await page.locator('#history .history-prompt').click();
  await expect(page.locator('#prompt')).toHaveValue('plus grande');
  await expect(page.locator('#prompt')).toBeFocused();
  await page.fill('#prompt', '');
  // Même chose par le bouton « Reprendre », visible sur chaque ligne.
  await page.locator('#history .history-reuse').click();
  await expect(page.locator('#prompt')).toHaveValue('plus grande');
  await page.fill('#prompt', '');
  await blur();
  await page.keyboard.down('c');
  await expect(page.locator('#compare-badge')).toHaveText('Avant « plus grande »');
  expect(await page.evaluate(() => window.astra.comparing)).toBe(true);
  await page.keyboard.up('c');
  await expect(page.locator('#compare-badge')).toBeHidden();
  const box = (await page.locator('#compare').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#compare-badge')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('#compare-badge')).toBeHidden();
  // Comparer ne change pas l'objet.
  expect(await seed()).toBe(4242);

  // « Revenir avant » ce prompt : barré, plus envoyé comme contexte ; rétablissable.
  await page.locator('#history .history-back').click();
  expect(await params()).toBe(moved);
  await expect(page.locator('#history li.undone')).toHaveCount(1);
  await page.fill('#prompt', 'bleue');
  await page.press('#prompt', 'Enter');
  await expect(page.locator('#history li')).toHaveCount(2);
  expect(contexts).toEqual([[], []]);
  await blur();
  await page.keyboard.press('Control+z');
  await expect(page.locator('#history li.undone')).toHaveCount(2);
  await page.keyboard.press('Control+y');
  await expect(page.locator('#history li.undone')).toHaveCount(1);

  // Dé : Ctrl+Z rend l'objet d'avant (nom, prompts), Ctrl+Y le tirage.
  const named = await page.evaluate(() => window.astra.state.name);
  // Objet modifié : le dé demande confirmation.
  page.once('dialog', (d) => d.accept());
  await page.click('#randomize');
  await expect(page.locator('#history li')).toHaveCount(0);
  const rolled = await params();
  await blur();
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => window.astra.state.name)).toBe(named);
  await expect(page.locator('#history li')).toHaveCount(2);
  await page.keyboard.press('Control+y');
  expect(await params()).toBe(rolled);

  // Dans la zone de texte, Ctrl+Z reste celui du texte.
  await page.fill('#prompt', 'abc');
  await page.press('#prompt', 'Control+z');
  expect(await params()).toBe(rolled);
  expect(errors).toEqual([]);
});
