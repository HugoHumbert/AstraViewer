// Version statique (site sans serveur, GitHub Pages) : bibliothèque dans le navigateur, IA appelée
// directement (Ollama sur l'ordinateur, Claude avec la clé du visiteur). Les IA sont simulées.
import { test, expect, type Page, type Route } from '@playwright/test';

declare global {
  interface Window {
    astra: any;
  }
}

/** Réponse d'une IA appelée depuis la page (autre origine) : en-têtes CORS, préliminaire OPTIONS compris. */
async function cors(route: Route, json: unknown, status = 200) {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  return route.fulfill({ status, headers, json });
}

async function open(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => window.astra?.state && !document.querySelector('#loading:not([hidden])'), null, { timeout: 60_000 });
  await page.waitForTimeout(800);
}

test('aucun appel à un serveur : bibliothèque dans le navigateur, gardée au rechargement', async ({ page }) => {
  const api: string[] = [];
  page.on('request', (r) => r.url().includes('/api/') && !r.url().includes('localhost:11434') && api.push(r.url()));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  // Pas de dossier de bibliothèque (rien à choisir sur l'ordinateur), pas de compte.
  await expect(page.locator('#library-folder')).toBeHidden();
  await page.fill('#name', 'Planète du navigateur');
  await page.click('#save');
  await expect(page.locator('#library-list li')).toHaveCount(1);
  await expect(page.locator('#library-list li img')).toHaveCount(1);
  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  await expect(page.locator('#library-list li')).toContainText('Planète du navigateur');
  // Rouvrir l'objet enregistré.
  await page.locator('#library-list li').first().click();
  await expect(page.locator('#name')).toHaveValue('Planète du navigateur');
  // Mentions légales dans le menu Paramètres (pas de compte), adresse relative (sous-dossier possible).
  await page.click('#settings-btn');
  await expect(page.locator('#legal-setting a')).toHaveAttribute('href', 'legal/fr.html');
  const legal = await page.request.get('legal/fr.html');
  expect(await legal.text()).toContain('GitHub, Inc.');
  expect(api).toEqual([]);
  expect(errors).toEqual([]);
});

test('Ollama injoignable : l’encart dit d’autoriser ce site (OLLAMA_ORIGINS)', async ({ page }) => {
  await page.route('http://localhost:11434/**', (r) => r.abort('connectionrefused'));
  await open(page);
  await page.locator('.tabs button[data-tab="prompt"]').click();
  await expect(page.locator('#ai-setup')).toContainText('OLLAMA_ORIGINS=http://localhost:5176');
});

test('Ollama sur l’ordinateur du visiteur : prompt envoyé directement', async ({ page }) => {
  const chats: any[] = [];
  await page.route('http://localhost:11434/**', (r) => {
    const url = r.request().url();
    if (url.endsWith('/api/tags')) return cors(r, { models: [{ name: 'qwen3:8b' }] });
    if (r.request().method() === 'POST') chats.push(r.request().postDataJSON());
    return cors(r, { message: { content: JSON.stringify({ name: 'Rougeoyante', params: {}, moons: { action: 'keep', list: [] } }) } });
  });
  await open(page);
  await page.locator('.tabs button[data-tab="prompt"]').click();
  await expect(page.locator('#edit')).toBeEnabled();
  await page.fill('#prompt', 'une planète rouge');
  await page.click('#edit');
  await expect(page.locator('#history li').first()).toContainText('Rougeoyante');
  // Retouche en deux temps (plan, puis les rubriques touchées), contexte assez grand pour tout le prompt.
  expect(chats).toHaveLength(2);
  expect(chats[0]).toMatchObject({ model: 'qwen3:8b', format: { required: ['plan', 'groups'] }, options: { num_ctx: 16384 } });
  expect(chats[1]).toMatchObject({ model: 'qwen3:8b', format: { required: ['name', 'params', 'moons'] } });
});

test('Claude avec la clé du visiteur : gardée dans le navigateur, appel direct à Anthropic', async ({ page }) => {
  await page.route('http://localhost:11434/**', (r) => r.abort('connectionrefused'));
  const keys: string[] = [];
  const messages: any[] = [];
  await page.route('https://api.anthropic.com/**', async (r) => {
    // `allHeaders` : `headers()` ne donne pas tous les en-têtes d'une requête vers une autre origine ; la
    // bibliothèque d'Anthropic envoie la clé en `authorization`.
    const h = await r.request().allHeaders();
    const key = h['x-api-key'] ?? h.authorization?.replace(/^Bearer /, '');
    if (r.request().method() !== 'OPTIONS') keys.push(key);
    if (r.request().url().includes('/v1/models')) return key?.endsWith('WXYZ') ? cors(r, { data: [], has_more: false }) : cors(r, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
    if (r.request().method() === 'POST') messages.push(r.request().postDataJSON());
    return cors(r, {
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 10 },
      content: [{ type: 'text', text: JSON.stringify({ name: 'Héliodore', params: {}, moons: { action: 'keep', list: [] } }) }],
    });
  });
  await open(page);
  await page.locator('.tabs button[data-tab="prompt"]').click();
  await page.click('#ai-source-tabs button[data-source="claude"]');
  await expect(page.locator('#ai-key')).toContainText('gardée dans ce navigateur');
  const input = page.locator('#ai-key input[type=password]');
  await input.fill('sk-ant-mauvaise-cle-0000');
  await input.press('Enter');
  await expect(page.locator('#ai-key .key-message')).toContainText('Clé d’API refusée');
  await input.fill('sk-ant-bonne-cle-1234-WXYZ');
  await input.press('Enter');
  await expect(page.locator('#ai-key .key-state')).toHaveText('Clé enregistrée (…WXYZ)');
  // La clé reste dans le navigateur : retrouvée après rechargement.
  await page.reload();
  await page.waitForFunction(() => window.astra?.state);
  await page.locator('.tabs button[data-tab="prompt"]').click();
  await expect(page.locator('#ai-source-tabs button.active')).toHaveText('Claude');
  await page.selectOption('#model', 'claude:claude-haiku-5-5');
  await page.fill('#prompt', 'une planète dorée');
  await page.click('#edit');
  await expect(page.locator('#history li').first()).toContainText('Héliodore');
  expect(messages).toHaveLength(1);
  expect(messages[0].model).toBe('claude-haiku-5-5');
  expect(keys.at(-1)).toBe('sk-ant-bonne-cle-1234-WXYZ');
});
