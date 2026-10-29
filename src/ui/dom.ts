// Petits outils d'interface partagés : sélecteur, stockage local, messages, indicateur d'attente, vignettes.

export const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

/** localStorage sans erreur (navigation privée, stockage bloqué). */
export const storage = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* stockage indisponible */ }
  },
};

let toastTimer: number | undefined;
/** Message bref en bas de l'écran (plus longtemps pour une erreur). */
export function toast(msg: string, error = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', error);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), error ? 6000 : 2500);
}

/** Indicateur d'attente (`#busy`) pendant `fn`. */
export async function busy<T>(text: string, fn: () => Promise<T>): Promise<T> {
  $('#busy-text').textContent = text;
  $('#busy').hidden = false;
  // Laisse le navigateur afficher l'indicateur avant un calcul bloquant.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  try {
    return await fn();
  } finally {
    $('#busy').hidden = true;
  }
}

/** Vignette d'un objet, ou case vide (aussi si l'image ne se charge pas). */
export function thumbnail(src: string | null): HTMLElement {
  const empty = () => Object.assign(document.createElement('span'), { className: 'noimg' });
  if (!src) return empty();
  const img = Object.assign(document.createElement('img'), { src, alt: '' });
  img.addEventListener('error', () => img.replaceWith(empty()));
  return img;
}
