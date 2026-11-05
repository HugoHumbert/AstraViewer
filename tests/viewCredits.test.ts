import { describe, expect, it } from 'vitest';
import { MemoryViewCredits } from '../server/viewCredits.ts';
import { checkViewCredits } from './viewCredits.contract.ts';

describe('tickets des prompts de vue (en mémoire)', () => {
  it('suit le même comportement que la version Supabase', async () => {
    await checkViewCredits(new MemoryViewCredits(), 'alice', 'bea');
  });

  it('un ticket expire après 15 minutes, une fiche à payer après 7 jours', async () => {
    let now = 0;
    const credits = new MemoryViewCredits(() => now);
    const ticket = (await credits.grant('alice', 5))!;
    await credits.remember('alice', 'star', { seed: 1 });
    now = 15 * 60_000 + 1;
    expect(await credits.take('alice', ticket)).toBe(false);
    expect(await credits.claim('alice', 'star', { seed: 1 })).toBe(true);
    await credits.remember('alice', 'star', { seed: 2 });
    now += 7 * 86_400_000 + 1;
    expect(await credits.claim('alice', 'star', { seed: 2 })).toBe(false);
  });
});
