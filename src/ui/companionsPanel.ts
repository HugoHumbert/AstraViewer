import { BLACKHOLE_SIZE, COMPANION_FIELDS, MAX_COMPANIONS, type Companion, type CompanionKind } from '../../shared/companions.ts';
import type { StarParams } from '../../shared/star.ts';
import type { Params } from '../../shared/spec.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { rangeRow, type ChangeKind, type ControlsPanel } from './controls.ts';

export interface CompanionsActions {
  /** Nouveau compagnon à ajouter à l'étoile (fiche par défaut, place libre). */
  create(star: StarParams, kind: CompanionKind): Companion;
  /** Ouvre le compagnon dans l'éditeur de son type. */
  edit(index: number): void;
}

const SECTION = 'companions';

/**
 * Section « Système » des réglages d'une étoile : étoiles et trous noirs compagnons ajoutés un à un
 * (deux au plus), leur taille et leur orbite ; chacun s'ouvre dans l'éditeur de son type.
 */
export function companionsSection(panel: () => ControlsPanel, actions: CompanionsActions) {
  return (params: Params, change: (params: Params, kind: ChangeKind, rerender?: boolean) => void): HTMLElement => {
    const p = params as unknown as StarParams;
    const det = document.createElement('details');
    det.className = 'moons companions';
    det.open = panel().isOpen(SECTION);
    det.addEventListener('toggle', () => panel().setOpen(SECTION, det.open));
    det.append(Object.assign(document.createElement('summary'), { textContent: t('companion.section', { n: p.companions.length, max: MAX_COMPANIONS }) }));
    if (!p.companions.length) det.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('companion.empty') }));

    p.companions.forEach((c, i) => {
      const card = document.createElement('div');
      card.className = 'moon-card';
      card.dataset.index = String(i);
      const head = document.createElement('div');
      head.className = 'moon-head';
      const kind = t(c.kind === 'star' ? 'companion.kindStar' : 'companion.kindBlackhole');
      head.append(Object.assign(document.createElement('span'), { className: 'moon-name', textContent: `${c.name} · ${kind}`, title: c.name }));
      const button = (label: MessageKey, title: MessageKey, fn: () => void) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'small', textContent: t(label), title: t(title) });
        b.addEventListener('click', (e) => {
          e.preventDefault();
          fn();
        });
        head.append(b);
      };
      button('moon.edit', 'companion.editTitle', () => actions.edit(i));
      button('moon.delete', 'companion.deleteTitle', () => {
        if (!confirm(t('companion.confirmDelete', { name: c.name }))) return;
        p.companions.splice(i, 1);
        change(params, 'commit', true);
      });
      card.append(head);
      // Étoile : vrai rayon (sa taille à côté de l'étoile principale en découle). Trou noir : taille du disque.
      if (c.kind === 'star') {
        card.append(
          rangeRow(t('companion.field.radius'), t('companion.doc.radius'), { min: 0.05, max: Math.max(0.05, p.radiusSolar), step: 0.01 }, c.params.radiusSolar, (v, kind) => {
            c.params.radiusSolar = v;
            change(params, kind);
          }),
        );
      } else {
        card.append(
          rangeRow(t('companion.field.size'), t('companion.doc.size'), BLACKHOLE_SIZE, c.size, (v, kind) => {
            c.size = v;
            change(params, kind);
          }),
        );
      }
      for (const f of COMPANION_FIELDS) {
        card.append(
          rangeRow(t(`companion.field.${f.key}` as MessageKey), t(`companion.doc.${f.key}` as MessageKey), f, c[f.key], (v, kind) => {
            c[f.key] = v;
            change(params, kind);
          }),
        );
      }
      det.append(card);
    });
    if (p.companions.length) det.append(Object.assign(document.createElement('p'), { className: 'row-note', textContent: t('companion.distanceNote') }));

    const full = p.companions.length >= MAX_COMPANIONS;
    const row = document.createElement('div');
    row.className = 'companion-add';
    for (const kind of ['star', 'blackhole'] as const) {
      const add = Object.assign(document.createElement('button'), {
        type: 'button',
        className: 'moon-add',
        textContent: t(kind === 'star' ? 'companion.addStar' : 'companion.addBlackhole'),
        disabled: full,
        title: full ? t('companion.max', { max: MAX_COMPANIONS }) : '',
      });
      add.dataset.kind = kind;
      add.addEventListener('click', (e) => {
        e.preventDefault();
        if (p.companions.length >= MAX_COMPANIONS) return;
        p.companions.push(actions.create(p, kind));
        panel().setOpen(SECTION, true);
        change(params, 'commit', true);
      });
      row.append(add);
    }
    det.append(row);
    return det;
  };
}
