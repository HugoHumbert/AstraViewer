import { describe, expect, it } from 'vitest';
import { linkStatus, linkTo, NO_LINK, paramsHash } from '../shared/link.ts';

const A = { seed: 1, rings: { enabled: false } };
const B = { seed: 1, rings: { enabled: true } };

describe('lien entre une copie (vue) et son original (bibliothèque)', () => {
  it('empreinte stable et sensible aux changements', () => {
    expect(paramsHash(A)).toBe(paramsHash(structuredClone(A)));
    expect(paramsHash(A)).not.toBe(paramsHash(B));
  });

  it('nouveau, supprimé, identique', () => {
    expect(linkStatus({ ...NO_LINK, params: A }, undefined)).toBe('new');
    expect(linkStatus({ ...linkTo('a', 't1', A), params: A }, null)).toBe('missing');
    expect(linkStatus({ ...linkTo('a', 't1', A), params: A }, { params: A, updatedAt: 't1' })).toBe('linked');
  });

  it('retouchée dans la vue : modifiée', () => {
    expect(linkStatus({ ...linkTo('a', 't1', A), params: B }, { params: A, updatedAt: 't1' })).toBe('modified');
  });

  it('original changé, copie intacte : à reprendre automatiquement', () => {
    expect(linkStatus({ ...linkTo('a', 't1', A), params: A }, { params: B, updatedAt: 't2' })).toBe('outdated');
  });

  it('changée des deux côtés : modifiée (rien n’est écrasé automatiquement)', () => {
    const C = { seed: 2 };
    expect(linkStatus({ ...linkTo('a', 't1', A), params: C }, { params: B, updatedAt: 't2' })).toBe('modified');
  });
});
