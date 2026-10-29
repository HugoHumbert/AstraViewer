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
