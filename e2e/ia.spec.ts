// IA et accès : sans IA, démo sur invitation, source de l'IA, service en ligne.
import { expect, test } from '@playwright/test';
import { open, showPrompt } from './helpers';

test('sans IA : encart explicatif, installation du modèle, bascule vers le mode manuel', async ({ page }) => {
  let status: object = { providers: [{ id: 'ollama', label: 'Ollama (local)', available: false, models: [], defaultModel: null, reason: 'offline', error: 'fetch failed' }] };
  await page.route('**/api/llm/status', (r) => r.fulfill({ json: status }));
  // Aucune clé, quelle que soit la machine (une clé dans le .env remplacerait le champ de saisie).
  await page.route('**/api/settings/keys', (r) => r.fulfill({ json: { claude: { source: null, hint: null }, openai: { source: null, hint: null } } }));
  await page.route('**/api/llm/pull', (r) =>
    r.fulfill({ contentType: 'application/x-ndjson', body: ['{"status":"pulling","total":100,"completed":40}', '{"status":"success"}', ''].join('\n') }),
  );
  await open(page, { mockLlm: false });
  await showPrompt(page);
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

  // Serveur injoignable : « Passer en mode manuel » mène aux curseurs.
  await page.route('**/api/llm/status', (r) => r.fulfill({ status: 502, body: '' }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.reload();
  await showPrompt(page);
  await expect(box).toContainText('ne répond pas');
  await box.getByRole('button', { name: 'Passer en mode manuel' }).click();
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
  await showPrompt(page);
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

test('prompt en attente : un seul à la fois, et le résultat va au bon objet', async ({ page }) => {
  // Chaque appel attend qu'on le libère : on agit sur l'interface pendant l'attente.
  const waiting: (() => void)[] = [];
  let calls = 0;
  await page.route('**/api/llm/generate', async (r) => {
    const n = ++calls;
    const body = r.request().postDataJSON();
    await new Promise<void>((done) => waiting.push(done));
    await r.fulfill({ json: { name: `Réponse ${n}`, params: body.current.params } });
  });
  const release = async () => {
    await expect.poll(() => waiting.length).toBe(1);
    waiting.shift()!();
  };
  await open(page);
  await showPrompt(page);
  const name = page.locator('#name');
  const toast = page.locator('#toast');

  // Double Entrée : un seul appel (un second serait décompté pour rien).
  await page.fill('#prompt', 'une planète rouge');
  await page.press('#prompt', 'Enter');
  await page.press('#prompt', 'Enter');
  await expect(page.locator('#edit')).toBeDisabled();
  await expect(toast).toContainText('déjà en cours');

  // Changement d'onglet pendant l'attente : le résultat va dans la planète, pas dans l'étoile affichée,
  // et le texte tapé entretemps pour l'étoile reste.
  await page.click('.modes button[data-type="star"]');
  await page.fill('#prompt', 'pour l’étoile');
  await release();
  await expect(toast).toContainText('« Réponse 1 » est prêt dans son onglet');
  expect(calls).toBe(1);
  await expect(page.locator('#edit')).toBeEnabled();
  await expect(page.locator('#prompt')).toHaveValue('pour l’étoile');
  await expect(name).toHaveValue('Nouvelle étoile');
  await expect(page.locator('#history li')).toHaveCount(0);
  await page.click('.modes button[data-type="planet"]');
  await expect(name).toHaveValue('Réponse 1');
  await expect(page.locator('#dirty')).toHaveClass(/on/);
  await expect(page.locator('#history li')).toHaveCount(1);

  // « Nouveau » pendant l'attente : le résultat n'écrase pas l'objet qui a remplacé celui du prompt.
  await page.fill('#prompt', 'plus de nuages');
  await page.press('#prompt', 'Enter');
  page.once('dialog', (d) => d.accept());
  await page.click('#new');
  await expect(name).toHaveValue('Nouvelle planète');
  await release();
  await expect(toast).toContainText('non appliqué');
  await expect(name).toHaveValue('Nouvelle planète');
  await expect(page.locator('#history li')).toHaveCount(0);
  await expect(page.locator('#edit')).toBeEnabled();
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
  await showPrompt(page);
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
  // Mentions légales et confidentialité lisibles avant de créer un compte.
  await expect(page.locator('#sign-in-legal')).toHaveAttribute('href', 'legal/fr.html');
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
  await showPrompt(page);
  await expect(page.locator('#demo-badge')).toHaveAttribute('title', /Créations enregistrées : 4 sur 50/);
  await expect(page.locator('#ai-source-tabs')).toBeHidden();
  await expect(page.locator('#ai-key')).toBeHidden();
  await expect(page.locator('#ai-note')).toHaveText('IA fournie par AstraViewer (Claude, d’Anthropic).');
  await expect(page.locator('#prompt')).toBeVisible();
  await expect(page.locator('#model')).toHaveValue('claude:claude-haiku-5-5');
  expect(calls.some((u) => u.includes('/api/settings/keys'))).toBe(false);

  await page.click('#settings-btn');
  await expect(page.locator('#account-setting')).toContainText('hugo@exemple.fr');
  await expect(page.locator('#account-setting a.legal-link')).toHaveAttribute('href', 'legal/fr.html');
  // Suppression du compte : rien ne part tant qu'on ne confirme pas.
  let deleted = 0;
  await page.route('**/api/account', (r) => (r.request().method() === 'DELETE' ? (deleted++, r.fulfill({ json: { ok: true } })) : r.abort()));
  await page.click('#delete-account');
  await expect(page.locator('dialog.choose')).toContainText('Rien ne pourra être récupéré');
  await page.locator('dialog.choose button', { hasText: 'Annuler' }).click();
  expect(deleted).toBe(0);
  // Le clic dans la boîte de dialogue a refermé le menu Paramètres.
  if (!(await page.locator('#sign-out').isVisible())) await page.click('#settings-btn');
  await page.click('#sign-out');
  await expect(gate).toBeVisible({ timeout: 30000 });

  // Reconnexion, puis suppression confirmée : retour à l'écran de connexion.
  await page.fill('#sign-in-address', 'hugo@exemple.fr');
  await page.click('#sign-in-email button');
  await page.fill('#sign-in-token', '654043');
  await page.click('#sign-in-code button.primary');
  await expect(gate).toBeHidden({ timeout: 30000 });
  await expect(page.locator('#demo-badge')).toHaveText('Prompts : 7');
  // Le menu ne répond qu'une fois l'interface démarrée : on réessaie jusqu'à le voir ouvert.
  await expect(async () => {
    if (!(await page.locator('#delete-account').isVisible())) await page.click('#settings-btn');
    await expect(page.locator('#delete-account')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30000 });
  await page.click('#delete-account');
  await page.locator('dialog.choose button', { hasText: 'Supprimer' }).click();
  await expect(gate).toBeVisible({ timeout: 30000 });
  expect(deleted).toBe(1);
});

test('service en ligne, bêta sur invitation : adresse refusée avant l’envoi du code, compte retiré de la liste', async ({ page }) => {
  // Comptes simulés. Connecté, la session dit que l'adresse n'est pas (ou plus) sur la liste.
  await page.route('**/api/session', (r) =>
    r.fulfill({
      json: {
        demo: false,
        accounts: { url: 'https://exemple.supabase.co', publishableKey: 'sb_publishable_test' },
        ...(r.request().headers().authorization ? { user: { email: 'ancien@exemple.fr' }, notInvited: true } : {}),
      },
    }),
  );
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: 'ancien@exemple.fr', user_metadata: { locale: 'fr' }, app_metadata: {} };
  const token = `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', exp })}.signature`;
  // Le crochet de Supabase refuse la création d'un compte hors de la liste (aucun e-mail envoyé).
  await page.route('https://exemple.supabase.co/auth/v1/otp**', (r) =>
    r.request().postDataJSON().email === 'inconnu@exemple.fr'
      ? r.fulfill({ status: 403, json: { code: 403, error_code: 'unexpected_failure', msg: 'notInvited' } })
      : r.fulfill({ json: {} }),
  );
  await page.route('https://exemple.supabase.co/auth/v1/verify**', (r) =>
    r.fulfill({ json: { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'rafraichir', user } }),
  );
  await page.route('https://exemple.supabase.co/auth/v1/user**', (r) => r.fulfill({ json: user }));
  await page.route('https://exemple.supabase.co/auth/v1/logout**', (r) => r.fulfill({ status: 204, body: '' }));
  await page.route('**/api/library/**', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.abort()));

  await page.goto('/');
  const gate = page.locator('#sign-in');
  await expect(gate).toBeVisible();
  await page.fill('#sign-in-address', 'inconnu@exemple.fr');
  await page.click('#sign-in-email button');
  // Demande notée par le crochet (table beta_requests).
  await expect(page.locator('#sign-in-error')).toHaveText('AstraViewer est en bêta sur invitation. Votre demande d’accès est enregistrée : réessayez avec cette adresse dans quelques jours.');
  await expect(page.locator('#sign-in-code')).toBeHidden();

  // Compte créé avant la liste (ou retiré) : connecté, il revient à l'écran de connexion, avec le message.
  await page.fill('#sign-in-address', 'ancien@exemple.fr');
  await page.click('#sign-in-email button');
  await page.fill('#sign-in-token', '654043');
  await page.click('#sign-in-code button.primary');
  await page.waitForLoadState('load');
  await expect(gate).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#sign-in-error')).toHaveText('AstraViewer est en bêta sur invitation, et cette adresse n’est pas encore invitée.');
  await expect(page.locator('#library-list')).toBeHidden();
  // La session refusée est oubliée : pas de rechargement sans fin.
  expect(await page.evaluate(() => localStorage.getItem('astra.auth'))).toBeNull();
  await page.screenshot({ path: 'test-results/beta-not-invited.png' });
});
