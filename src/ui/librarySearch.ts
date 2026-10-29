import { normalize } from './autocomplete.ts';

/**
 * Objets de la bibliothèque dont le nom contient la recherche (n'importe où, accents et majuscules
 * ignorés ; plusieurs mots : tous doivent y être).
 */
export function filterByName<T extends { name: string }>(entries: T[], query: string): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => {
    const n = normalize(e.name);
    return words.every((w) => n.includes(w));
  });
}

/**
 * Sélection après un clic sur `id` dans la liste affichée (`visible`, dans l'ordre) : bascule
 * l'élément ; avec Maj, sélectionne toute la plage depuis le dernier élément cliqué (`anchor`).
 */
export function toggleSelection(selected: Set<string>, visible: string[], id: string, anchor: string | null, range: boolean): Set<string> {
  const next = new Set(selected);
  const from = anchor === null ? -1 : visible.indexOf(anchor);
  const to = visible.indexOf(id);
  if (range && from >= 0 && to >= 0) {
    const [a, b] = from < to ? [from, to] : [to, from];
    for (const v of visible.slice(a, b + 1)) next.add(v);
  } else if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
