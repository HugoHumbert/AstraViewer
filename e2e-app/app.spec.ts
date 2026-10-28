import { _electron as electron, expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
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
  const e: Record<string, string> = { ...(process.env as Record<string, string>), ASTRA_HOME: home, PORT, ASTRA_NO_UPDATE: '1' };
  delete e.ELECTRON_RUN_AS_NODE; // défini par le terminal de VS Code
  return e;
}

test('application de bureau : fenêtre, rendu, bibliothèque, une seule instance', async () => {
  const home = mkdtempSync(join(tmpdir(), 'astra-app-'));
  const app = await electron.launch({ executablePath: EXE, args: launchArgs, env: env(home) });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.waitForFunction(() => (window as unknown as { astra?: { state?: unknown } }).astra?.state, null, { timeout: 60_000 });
    await page.waitForTimeout(1500);

    expect(page.url()).toBe(`http://127.0.0.1:${PORT}/`);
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
