import { expect } from 'vitest';
import type { ViewCredits } from '../server/viewCredits.ts';

/**
 * Comportement attendu de toute version de `ViewCredits` (en mémoire : `viewCredits.test.ts` ; Supabase :
 * `supabase.live.test.ts`). `alice` et `bea` : deux comptes existants.
 */
export async function checkViewCredits(credits: ViewCredits, alice: string, bea: string) {
  expect(await credits.grant(alice, 0)).toBeUndefined();
  const ticket = (await credits.grant(alice, 2))!;
  expect(ticket).toMatch(/^[0-9a-f]{32}$/);
  // Seulement pour son compte, et pas plus d'appels que prévu.
  expect(await credits.take(bea, ticket)).toBe(false);
  expect(await credits.take(alice, 'f'.repeat(32))).toBe(false);
  expect(await credits.take(alice, { ticket })).toBe(false);
  expect(await credits.take(alice, ticket)).toBe(true);
  expect(await credits.take(alice, ticket)).toBe(true);
  expect(await credits.take(alice, ticket)).toBe(false);
  await credits.giveBack(ticket);
  expect(await credits.take(alice, ticket)).toBe(true);

  // Une fiche obtenue par un ticket se paie une fois, par son seul compte.
  const params = { seed: 42, temperature: 3200 };
  expect(await credits.claim(alice, 'star', params)).toBe(false);
  await credits.remember(alice, 'star', params);
  expect(await credits.claim(bea, 'star', params)).toBe(false);
  expect(await credits.claim(alice, 'planet', params)).toBe(false);
  expect(await credits.claim(alice, 'star', { ...params, seed: 43 })).toBe(false);
  expect(await credits.claim(alice, 'star', params)).toBe(true);
  expect(await credits.claim(alice, 'star', params)).toBe(false);
  // Enregistrement échoué : de nouveau à payer.
  await credits.unclaim(alice, 'star', params);
  expect(await credits.claim(alice, 'star', params)).toBe(true);

  // Prises simultanées : jamais plus que le ticket ne permet.
  const busy = (await credits.grant(alice, 3))!;
  const taken = await Promise.all(Array.from({ length: 6 }, () => credits.take(alice, busy)));
  expect(taken.filter(Boolean)).toHaveLength(3);
}
