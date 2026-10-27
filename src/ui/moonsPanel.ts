import { MAX_MOONS, MOON_FIELDS, type Moon } from '../../shared/moons.ts';
import type { PlanetParams } from '../../shared/planet.ts';
import type { Params } from '../../shared/spec.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { rangeRow, type ChangeKind, type ControlsPanel } from './controls.ts';

export interface MoonsActions {
  /** Nouvelle lune à ajouter à la planète (fiche par défaut, place libre). */
  create(planet: PlanetParams): Moon;
  /** Ouvre la lune dans l'éditeur. */
  edit(index: number): void;
}

const SECTION = 'moons';

/**
 * Section « Lunes » des réglages d'une planète : les lunes ajoutées une à une (5 au plus),
 * leur taille, distance, position sur l'orbite et rotation propre ; chacune s'ouvre dans l'éditeur.
 */
export function moonsSection(panel: () => ControlsPanel, actions: MoonsActions) {
  return (params: Params, change: (params: Params, kind: ChangeKind, rerender?: boolean) => void): HTMLElement => {
    const p = params as unknown as PlanetParams;
    const det = document.createElement('details');
    det.className = 'moons';
    det.open = panel().isOpen(SECTION);
    det.addEventListener('toggle', () => panel().setOpen(SECTION, det.open));
    det.append(Object.assign(document.createElement('summary'), { textContent: t('moon.section', { n: p.moons.length, max: MAX_MOONS }) }));
    if (!p.moons.length) det.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('moon.empty') }));

    p.moons.forEach((moon, i) => {
      const card = document.createElement('div');
      card.className = 'moon-card';
      card.dataset.index = String(i);
      const head = document.createElement('div');
      head.className = 'moon-head';
      head.append(Object.assign(document.createElement('span'), { className: 'moon-name', textContent: moon.name, title: moon.name }));
      const button = (label: MessageKey, title: MessageKey, fn: () => void) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: t(label), title: t(title) });
        b.addEventListener('click', (e) => {
          e.preventDefault();
          fn();
        });
        head.append(b);
      };
      button('moon.edit', 'moon.editTitle', () => actions.edit(i));
      button('moon.delete', 'moon.deleteTitle', () => {
        if (!confirm(t('moon.confirmDelete', { name: moon.name }))) return;
        p.moons.splice(i, 1);
        change(params, 'commit', true);
      });
      card.append(head);
      // Rayon réel de la lune : sa taille à l'écran en découle (rapport à celui de la planète).
      card.append(
        rangeRow(t('moon.field.radius'), t('moon.doc.radius'), { min: 200, max: Math.max(200, p.radiusKm), step: 10 }, moon.params.radiusKm, (v, kind) => {
          moon.params.radiusKm = v;
          change(params, kind);
        }),
      );
      for (const f of MOON_FIELDS) {
        card.append(
          rangeRow(t(`moon.field.${f.key}` as MessageKey), t(`moon.doc.${f.key}` as MessageKey), f, moon[f.key], (v, kind) => {
            moon[f.key] = v;
            change(params, kind);
          }),
        );
      }
      det.append(card);
    });
    if (p.moons.length) det.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('controls.moonDistanceNote') }));

    const add = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'moon-add',
      textContent: t('moon.add'),
      disabled: p.moons.length >= MAX_MOONS,
      title: p.moons.length >= MAX_MOONS ? t('moon.max', { max: MAX_MOONS }) : '',
    });
    add.addEventListener('click', (e) => {
      e.preventDefault();
      if (p.moons.length >= MAX_MOONS) return;
      p.moons.push(actions.create(p));
      panel().setOpen(SECTION, true);
      change(params, 'commit', true);
    });
    det.append(add);
    return det;
  };
}
