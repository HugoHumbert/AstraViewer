import { VIEW_LIMITS, type ViewParams } from '../../shared/view.ts';
import type { Params } from '../../shared/spec.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { icon } from './icons.ts';
import { rangeRow, type ChangeKind, type ControlsPanel } from './controls.ts';

const SECTION = 'scene-elements';

/** Curseurs de placement d'un élément (libellés traduits par `viewElement.field.<clé>`). */
const FIELDS = [
  { key: 'x', min: -VIEW_LIMITS.x, max: VIEW_LIMITS.x, step: 0.01 },
  { key: 'y', min: -VIEW_LIMITS.y, max: VIEW_LIMITS.y, step: 0.01 },
  { key: 'size', min: VIEW_LIMITS.sizeMin, max: VIEW_LIMITS.sizeMax, step: 0.005 },
] as const;

/** Icône devant chaque libellé : l'œil trouve le réglage sans lire. */
const ICONS = { x: 'horizontal', y: 'vertical', size: 'size' } as const;

/**
 * Section « Dans l'image » des réglages d'une vue : position et taille à l'écran de chaque objet
 * (le champ d'astéroïdes, décor autour de la caméra, n'en a pas).
 */
export function sceneControlsSection(panel: () => ControlsPanel) {
  return (params: Params, change: (params: Params, kind: ChangeKind, rerender?: boolean) => void): HTMLElement => {
    const p = params as unknown as ViewParams;
    const det = document.createElement('details');
    det.className = 'moons scene-elements';
    det.open = panel().isOpen(SECTION);
    det.addEventListener('toggle', () => panel().setOpen(SECTION, det.open));
    det.append(Object.assign(document.createElement('summary'), { textContent: t('viewElement.section', { n: p.scene.elements.length }) }));
    if (!p.scene.elements.length) det.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('viewElement.empty') }));

    p.scene.elements.forEach((e, i) => {
      const card = document.createElement('div');
      card.className = 'moon-card';
      card.dataset.index = String(i);
      const head = document.createElement('div');
      head.className = 'moon-head';
      head.append(Object.assign(document.createElement('span'), { className: 'moon-name', textContent: `${e.name} · ${t(`type.${e.type}` as MessageKey)}`, title: e.name }));
      card.append(head);
      if (e.type === 'asteroids') {
        card.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('viewElement.around') }));
      } else {
        for (const f of FIELDS) {
          const row = rangeRow(t(`viewElement.field.${f.key}` as MessageKey), t(`viewElement.doc.${f.key}` as MessageKey), f, e[f.key], (v, kind) => {
            e[f.key] = v;
            change(params, kind);
          });
          row.querySelector('.row-label')!.prepend(icon(ICONS[f.key], 'icon row-icon'));
          card.append(row);
        }
      }
      det.append(card);
    });
    if (p.scene.elements.some((e) => e.type !== 'asteroids')) {
      det.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('viewElement.depthNote') }));
    }
    return det;
  };
}
