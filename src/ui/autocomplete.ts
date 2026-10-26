// Autocomplétion des noms de la bibliothèque dans le champ de prompt (vues).

export interface Suggestion {
  id: string;
  type: string;
  name: string;
  thumb: string | null;
}

export interface Completion {
  /** Portion du texte à remplacer : [start, end). */
  start: number;
  end: number;
  items: Suggestion[];
}

/** Forme comparable : minuscules, sans accents ni ponctuation superflue. */
export const normalize = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[«»"“”]/g, '').trim();

/** Le nom commence par la requête, ou l'un de ses mots commence par elle. */
function matches(name: string, query: string): number {
  const n = normalize(name);
  const q = normalize(query);
  if (!q) return 1;
  if (n.startsWith(q)) return 3;
  if (n.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 2;
  return 0;
}

const MAX_ITEMS = 8;

/**
 * Cherche une complétion pour le texte avant le curseur.
 * - Après un « @ » (sans saut de ligne entre les deux) : tout ce qui suit est la requête, liste
 *   complète si elle est vide.
 * - Sinon : les 1 à 4 derniers mots, à partir de 3 lettres, s'ils commencent un nom connu
 *   (la plus longue suite qui correspond l'emporte, pour les noms en plusieurs mots).
 */
export function findCompletion(text: string, caret: number, entries: Suggestion[]): Completion | null {
  const before = text.slice(0, caret);
  // Pas de complétion juste après un nom déjà inséré entre guillemets.
  if (/»\s*$/.test(before) || /"\s*$/.test(before)) return null;

  const rank = (query: string) =>
    entries
      .map((e) => ({ e, score: matches(e.name, query) }))
      .filter((x) => x.score > 0)
      // Déjà écrit en entier : inutile de le proposer.
      .filter((x) => normalize(x.e.name) !== normalize(query))
      .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
      .slice(0, MAX_ITEMS)
      .map((x) => x.e);

  const at = before.lastIndexOf('@');
  if (at >= 0 && !before.slice(at).includes('\n') && caret - at <= 40) {
    const items = rank(before.slice(at + 1));
    return items.length ? { start: at, end: caret, items } : null;
  }

  const words = [...before.matchAll(/[\p{L}\p{N}'’-]+/gu)];
  if (!words.length) return null;
  const last = words[words.length - 1];
  // Le curseur doit être à la fin du mot (on est en train de l'écrire).
  if (last.index! + last[0].length !== before.length) return null;
  for (let k = Math.min(4, words.length); k >= 1; k--) {
    const first = words[words.length - k];
    const query = before.slice(first.index!);
    if (normalize(query).replace(/[^a-z0-9]/g, '').length < 3) continue;
    const items = rank(query).filter((e) => matches(e.name, query) >= 2);
    if (items.length) return { start: first.index!, end: caret, items };
  }
  return null;
}

/** Texte après insertion de `name` à la place de la complétion, et nouvelle position du curseur. */
export function applyCompletion(text: string, c: Completion, name: string, quotes: [string, string]): { text: string; caret: number } {
  const inserted = `${quotes[0]}${name}${quotes[1]}`;
  const after = text.slice(c.end);
  const space = after.startsWith(' ') || after.startsWith(',') || after.startsWith('.') ? '' : ' ';
  const out = text.slice(0, c.start) + inserted + space + after;
  return { text: out, caret: c.start + inserted.length + space.length };
}

/**
 * Liste de suggestions attachée à un champ de texte : clavier (↑ ↓ Entrée Tab Échap) et souris.
 * `entries` donne la bibliothèque courante ; `enabled` dit si l'autocomplétion est active.
 */
export class Autocomplete {
  readonly el = document.createElement('ul');
  private current: Completion | null = null;
  private selected = 0;

  constructor(
    private input: HTMLTextAreaElement,
    private entries: () => Suggestion[],
    private enabled: () => boolean,
    private typeLabel: (type: string) => string,
    private quotes: () => [string, string],
  ) {
    this.el.className = 'suggestions';
    this.el.hidden = true;
    this.el.setAttribute('role', 'listbox');
    input.insertAdjacentElement('afterend', this.el);
    input.addEventListener('input', () => this.update());
    input.addEventListener('click', () => this.update());
    input.addEventListener('blur', () => setTimeout(() => this.close(), 120));
    // En phase de capture : passe avant le raccourci Ctrl+Entrée du champ.
    input.addEventListener('keydown', (e) => this.onKey(e), true);
  }

  /** Vrai si la liste est ouverte (Entrée sert alors à choisir). */
  get open() {
    return !this.el.hidden;
  }

  update() {
    if (!this.enabled()) return this.close();
    const c = findCompletion(this.input.value, this.input.selectionStart ?? this.input.value.length, this.entries());
    if (!c) return this.close();
    this.current = c;
    this.selected = Math.min(this.selected, c.items.length - 1);
    this.render();
  }

  close() {
    this.current = null;
    this.selected = 0;
    this.el.hidden = true;
  }

  private render() {
    const c = this.current!;
    this.el.replaceChildren();
    c.items.forEach((item, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.classList.toggle('active', i === this.selected);
      const img = item.thumb
        ? Object.assign(document.createElement('img'), { src: item.thumb, alt: '' })
        : Object.assign(document.createElement('span'), { className: 'noimg' });
      const name = Object.assign(document.createElement('span'), { className: 'sg-name', textContent: item.name });
      const type = Object.assign(document.createElement('span'), { className: 'sg-type', textContent: this.typeLabel(item.type) });
      li.append(img, name, type);
      // mousedown plutôt que click : le champ ne perd pas le focus avant le choix.
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.choose(i);
      });
      this.el.append(li);
    });
    this.el.hidden = false;
  }

  private onKey(e: KeyboardEvent) {
    if (!this.open || !this.current) return;
    const n = this.current.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.selected = (this.selected + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      this.render();
    } else if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) || e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.choose(this.selected);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  }

  private choose(i: number) {
    const c = this.current;
    if (!c) return;
    const r = applyCompletion(this.input.value, c, c.items[i].name, this.quotes());
    this.input.value = r.text;
    this.input.setSelectionRange(r.caret, r.caret);
    this.input.focus();
    this.close();
  }
}
