/**
 * Petites icônes au trait (en `currentColor`, couleur réglée par la classe CSS) : l'œil trouve le
 * réglage ou le bouton sans avoir à lire.
 */
const PATHS = {
  // Double flèche horizontale.
  horizontal: '<path d="M2 8h12M5 5 2 8l3 3M11 5l3 3-3 3"/>',
  // Double flèche verticale.
  vertical: '<path d="M8 2v12M5 5l3-3 3 3M5 11l3 3 3-3"/>',
  // Coins qui s'écartent d'un disque : la taille.
  size: '<circle cx="8" cy="8" r="2.5"/><path d="M2 5.5V2h3.5M14 5.5V2h-3.5M2 10.5V14h3.5M14 10.5V14h-3.5"/>',
  camera: '<rect x="1.5" y="4.5" width="9" height="7" rx="1.5"/><path d="M10.5 7 14.5 5v6l-4-2"/>',
  // Croix fléchée : déplacer.
  move: '<path d="M8 1.5v13M1.5 8h13M6 3.5l2-2 2 2M6 12.5l2 2 2-2M3.5 6l-2 2 2 2M12.5 6l2 2-2 2"/>',
  // Cadre et flèche de retour.
  reframe: '<path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3"/><circle cx="8" cy="8" r="1.5"/>',
  // Globe : la langue.
  language: '<circle cx="8" cy="8" r="6.5"/><path d="M1.5 8h13M8 1.5c-2.2 2.4-2.2 10.6 0 13M8 1.5c2.2 2.4 2.2 10.6 0 13"/>',
  // Jauge : la qualité d'affichage.
  quality: '<path d="M2 12a6 6 0 1 1 12 0"/><path d="M8 12l3-4"/><circle cx="8" cy="12" r="0.8"/>',
  // Disque à moitié plein : le thème.
  theme: '<circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/>',
  // Flèches en cercle : les mises à jour.
  update: '<path d="M13.5 8A5.5 5.5 0 0 1 3.6 11.3M2.5 8a5.5 5.5 0 0 1 9.9-3.3"/><path d="M12.6 1.8v3h-3M3.4 14.2v-3h3"/>',
  add: '<path d="M8 3v10M3 8h10"/>',
  // Silhouette : le compte.
  account: '<circle cx="8" cy="5.5" r="3"/><path d="M2.5 14.5c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/>',
  // Flèche qui revient en arrière : annuler ; son miroir : rétablir.
  undo: '<path d="M5.5 3.5 2 7l3.5 3.5"/><path d="M2 7h7.5a4 4 0 0 1 0 8H7"/>',
  redo: '<path d="M10.5 3.5 14 7l-3.5 3.5"/><path d="M14 7H6.5a4 4 0 0 0 0 8H9"/>',
  // Cadre coupé en deux, une moitié pleine : avant / après.
  compare: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M8 1v14"/><path d="M8 2.5h5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H8z" fill="currentColor" stroke="none" opacity="0.45"/>',
  // Viseur : le point de netteté.
  focus: '<circle cx="8" cy="8" r="4.5"/><path d="M8 1v4M8 11v4M1 8h4M11 8h4"/>',
  // Pinceau (manche en biais, touffe en bas) : peindre une couche.
  brush: '<path d="M14.5 1.5 7.5 8.5"/><path d="M7.5 8.5 9 10 14.5 3"/><path d="M6.5 9.5c-2 0-3 1.2-3 2.8 0 1-.8 1.7-2 1.7 1.2 1.2 3 1.5 4.4 1 1.5-.5 2.4-2 2.1-3.5z" fill="currentColor" stroke="none"/>',
  // Gomme : bloc incliné, moitié pleine.
  eraser: '<path d="M9.5 2.5 14 7l-6.5 6.5H4L1.8 11.3a1.2 1.2 0 0 1 0-1.7z"/><path d="M5.5 6.5 10 11" /><path d="M7 14.5h7"/>',
  // Œil ouvert / barré : retouches affichées ou masquées.
  eye: '<path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/>',
  eyeOff: '<path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z" opacity="0.5"/><path d="M2 14 14 2"/>',
  close: '<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, className = 'icon'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = PATHS[name];
  return svg;
}

/** Remplace chaque `data-icon` de `root` par son icône, devant le contenu. */
export function applyIcons(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-icon]')) el.prepend(icon(el.dataset.icon as IconName));
}
