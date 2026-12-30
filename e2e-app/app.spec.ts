import { _electron as electron, expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Application de bureau (Electron) préparée par `npm run test:app` dans `build/app`, ou application
// empaquetée si `ASTRA_APP_EXE` la désigne (`release/win-unpacked/AstraViewer.exe`).
// Données dans un dossier temporaire et port d'essai : rien ne touche aux vraies créations.
const APP = join(import.meta.dirname, '..', 'build', 'app');
const EXE = process.env.ASTRA_APP_EXE;
const launchArgs = EXE ? [] : [APP];
const PORT = '5195';

function env(home: string) {
  const e: Record<string, string> = {
    ...(process.env as Record<string, string>),
    ASTRA_HOME: home,
    // Indépendant de l'application installée (verrou d'instance, préférences, journal).
    ASTRA_USER_DATA: join(home, 'electron'),
    PORT,
    ASTRA_NO_UPDATE: '1',
  };
  delete e.ELECTRON_RUN_AS_NODE; // défini par le terminal de VS Code
  delete e.ANTHROPIC_API_KEY;
  delete e.OPENAI_API_KEY;
  return e;
}

test('application de bureau : fenêtre, rendu, bibliothèque, une seule instance', async () => {
  const home = mkdtempSync(join(tmpdir(), 'astra-app-'));
  const app = await electron.launch({ executablePath: EXE, args: launchArgs, env: env(home) });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Interface compilée servie avec la politique de contenu du serveur : rien ne doit être bloqué.
    page.on('console', (m) => void (/Content Security Policy/i.test(m.text()) && errors.push(m.text())));
    await page.waitForFunction(() => (window as unknown as { astra?: { state?: unknown } }).astra?.state, null, { timeout: 60_000 });
    await page.waitForTimeout(1500);

    expect(page.url()).toBe(`http://127.0.0.1:${PORT}/`);
    expect(await page.evaluate(() => fetch('/').then((r) => r.headers.get('content-security-policy')))).toContain("script-src 'self'");
    expect(await page.title()).toBe('AstraViewer');
    // Pas de barre de menus ; la carte graphique est nommée (la détection de qualité s'en sert).
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')!;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    });
    console.log(`Carte graphique : ${gpu}`);
    expect(gpu).not.toBe('');

    // Bibliothèque dans le dossier de l'utilisateur ; choix du dossier par la boîte native.
    const folder = await page.evaluate(() => fetch('/api/settings/library').then((r) => r.json()));
    expect(folder).toMatchObject({ path: join(home, 'library'), isDefault: true, canPick: true });
    await expect(page.locator('#library-folder .lf-path')).toHaveText('…\\' + home.split('\\').pop() + '\\library');
    await page.evaluate(() =>
      fetch('/api/library/planet/essai-app', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Essai', params: {} }),
      }),
    );
    expect(existsSync(join(home, 'library', 'planet', 'essai-app.json'))).toBe(true);

    // Un lien vers un autre site ne remplace pas l'application (il s'ouvrirait dans le navigateur).
    await app.evaluate(({ shell }) => {
      const calls: string[] = [];
      shell.openExternal = async (url: string) => void calls.push(url);
      (globalThis as unknown as { calls: string[] }).calls = calls;
    });
    await page.evaluate(() => window.open('https://ollama.com/download', '_blank'));
    await page.waitForTimeout(300);
    expect(await app.evaluate(() => (globalThis as unknown as { calls: string[] }).calls)).toEqual(['https://ollama.com/download']);
    expect(app.windows()).toHaveLength(1);

    // Menu Paramètres : version et mises à jour (désactivées hors application installée) ;
    // le thème choisi est aussi celui du cadre de la fenêtre.
    // Premier lancement : sombre partout, quel que soit le thème de Windows.
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    expect(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark');
    await page.click('#settings-btn');
    await expect(page.locator('#theme button.active')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('#updates')).toBeVisible();
    await expect(page.locator('#updates .setting-note')).toHaveText(/^Version \d+\.\d+\.\d+$/);
    await expect(page.locator('#updates .update-status')).toContainText('application installée');
    await expect(page.locator('#update-btn')).toBeDisabled();
    await page.click('#theme button[data-theme="light"]');
    await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('light');
    await page.click('#theme button[data-theme="dark"]');
    await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('dark');
    await page.keyboard.press('Escape');

    // Second lancement : il rend la main tout de suite (la fenêtre existante est ramenée).
    const second = spawn(EXE ?? ((await import('electron')).default as unknown as string), launchArgs, { env: env(home) });
    const code = await new Promise<number | null>((r) => second.on('exit', r));
    expect(code).toBe(0);
    expect(app.windows()).toHaveLength(1);

    await page.screenshot({ path: 'test-results/app-window.png' });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('application de bureau : fermer avec des modifications non enregistrées pose la question', async () => {
  const home = mkdtempSync(join(tmpdir(), 'astra-app-'));
  const app = await electron.launch({ executablePath: EXE, args: launchArgs, env: env(home) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => (window as unknown as { astra?: { state?: unknown } }).astra?.state, null, { timeout: 60_000 });
    await page.evaluate(() => ((window as unknown as { astra: { state: { dirty: boolean } } }).astra.state.dirty = true));
    // Boîte de dialogue simulée : d'abord « Annuler », puis « Quitter sans enregistrer ».
    await app.evaluate(({ dialog }) => {
      const answers = [1, 0];
      const asked: string[] = [];
      (globalThis as unknown as { asked: string[] }).asked = asked;
      dialog.showMessageBox = (async (_w: unknown, o: { message: string }) => (asked.push(o.message), { response: answers.shift()!, checkboxChecked: false })) as never;
    });
    const closed = new Promise<void>((r) => app.process().on('exit', () => r()));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await page.waitForTimeout(800);
    expect(await app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)).toEqual(['Quitter sans enregistrer ?']);
    expect(app.windows()).toHaveLength(1); // « Annuler » : la fenêtre reste
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await closed; // « Quitter sans enregistrer » : l'application se ferme
  } finally {
    await app.close().catch(() => {});
    rmSync(home, { recursive: true, force: true });
  }
});

// Exigé par winget (règle 1.5.4) : clés d'API chiffrées sur le disque (safeStorage : DPAPI sous Windows).
test('application de bureau : clés d\'API chiffrées, ancien fichier en clair converti', async () => {
  const home = mkdtempSync(join(tmpdir(), 'astra-app-'));
  const keys = join(home, '.astra', 'keys.json');
  mkdirSync(join(home, '.astra'), { recursive: true });
  writeFileSync(keys, JSON.stringify({ claude: 'sk-ant-essai-chiffrement-1234' }));
  const app = await electron.launch({ executablePath: EXE, args: launchArgs, env: env(home) });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => (window as unknown as { astra?: { state?: unknown } }).astra?.state, null, { timeout: 60_000 });
    const info = await page.evaluate(() => fetch('/api/settings/keys').then((r) => r.json()));
    expect(info.claude).toEqual({ source: 'app', hint: '…1234' });
    const disk = readFileSync(keys, 'utf8');
    expect(disk).not.toContain('sk-ant');
    expect(JSON.parse(disk)).toMatchObject({ protected: 'safeStorage' });
    // Retirer la clé l'enlève aussi du fichier.
    await page.evaluate(() => fetch('/api/settings/keys/claude', { method: 'DELETE' }));
    expect(JSON.parse(readFileSync(keys, 'utf8')).keys).toEqual({});
  } finally {
    await app.close();
    rmSync(home, { recursive: true, force: true });
  }
});
