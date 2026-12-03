// Aides communes aux tests de bout en bout (e2e/*.spec.ts).
import type { Page } from '@playwright/test';

declare global {
  interface Window {
    astra: any;
  }
}

/** Capture la vue en petit et renvoie la luminance moyenne et son écart-type (0..255). */
export async function viewStats(page: Page) {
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

export function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

/** Ouvre l'application. L'état de l'IA est simulé (disponible) : les tests ne dépendent pas d'Ollama. */
export async function open(page: Page, { mockLlm = true } = {}) {
  if (mockLlm) {
    await page.route('**/api/llm/status', (r) =>
      r.fulfill({ json: { providers: [{ id: 'ollama', label: 'Ollama (local)', available: true, models: ['qwen3:8b'], defaultModel: 'qwen3:8b' }] } }),
    );
  }
  await page.goto('/');
  await page.waitForFunction(() => window.astra?.state);
  await page.waitForTimeout(800);
}

/** Affiche l'onglet Prompt (le mode manuel est l'onglet par défaut). */
export async function showPrompt(page: Page) {
  await page.locator('.tabs button[data-tab="prompt"]').click();
}
