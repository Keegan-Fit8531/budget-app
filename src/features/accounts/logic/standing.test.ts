import { describe, expect, it } from 'vitest';
import { accountStanding, extraBeyondBuffers } from './standing';
import { billsBudget, budget } from '../../../testing/fixtures';

const TODAY = '2026-11-25';

/** Rent on Saturdays ($400), Level amount in $10 steps, from a monthly pay (the 19th); `balance` in it today. All made up. */
function rent(balance: number) {
  const b = budget();
  b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs', round: 1000 });
  b.split.push({ accountId: 'rent', amount: 0, mode: 'smooth' });
  b.items.push({ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-21', accountId: 'rent' });
  b.balances = { rent: { amount: balance, asOf: TODAY } };
  return b;
}

describe('a Level amount account’s Buffer and Extra (Accounts)', () => {
  it('what’s left after this pay’s bills splits into the buffer later pays need, with what paydays send, and the extra beyond it', () => {
    // $1,600 in, $1,200 of rent still to come: $400 left. The next 9 pays send $1,740 each (rounded up to $10 steps)
    // for $16,000 of rent: $340 of it is needed, and the $60 the rounding leaves over can move out.
    const s = accountStanding(rent(160000), 'rent', TODAY);
    expect([s.label, s.amount, s.needed, s.extra, s.tileNote]).toEqual(['Buffer', 34000, 34000, 6000, 'for 19 Aug']);
    expect(s.bufferText).toContain('$60 extra');
    expect(extraBeyondBuffers(rent(160000), ['rent'], TODAY)).toEqual({ total: 6000, names: ['Rent'] });
  });

  it('with less in it, the paydays send more: all of it is buffer, no extra, and not short', () => {
    const s = accountStanding(rent(130000), 'rent', TODAY);
    expect([s.label, s.amount, s.extra, s.tileNote]).toEqual(['Buffer', 10000, 0, 'for 18 Dec']);
    expect(extraBeyondBuffers(rent(130000), ['rent'], TODAY).total).toBe(0);
  });
});

describe('a bill due on the next payday itself (Accounts)', () => {
  // Payday is Friday 18 Dec. A $90 bill goes out that morning, before pay lands, so the money for it has to be here the day before.
  const eve = (balance: number) => accountStanding(billsBudget([{ name: 'Water', amount: 9000, start: '2026-12-18' }], {}, balance, '2026-12-17'), 'bills', '2026-12-17');

  it('is Short the day before when what’s left doesn’t cover it, by what’s missing', () => {
    const s = eve(5000);
    expect([s.label, s.amount, s.tileNote]).toEqual(['Short', 4000, 'for 18 Dec']);
  });

  it('isn’t counted as spare when it does', () => {
    const s = eve(12000);
    expect([s.label, s.amount]).toEqual(['Spare', 3000]);
  });
});
