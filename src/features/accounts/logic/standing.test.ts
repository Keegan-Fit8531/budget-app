import { describe, expect, it } from 'vitest';
import { accountStanding, extraBeyondBuffers } from './standing';
import { budget } from '../../../testing/fixtures';

const TODAY = '2026-11-25';

/** Rent on Saturdays ($400), Build up, from a monthly pay (the 19th); `balance` in it today. All made up. */
function rent(balance: number) {
  const b = budget();
  b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' });
  b.split.push({ accountId: 'rent', amount: 0, mode: 'build' });
  b.items.push({ id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-21', accountId: 'rent' });
  b.balances = { rent: { amount: balance, asOf: TODAY } };
  return b;
}

describe('a Build up account’s Buffer and Extra (Accounts)', () => {
  it('what’s left after this pay’s bills splits into the buffer it needs at its usual payday amount and the extra beyond it', () => {
    // $1,600 in, $1,200 of rent still to come: $400 left, $346.39 of it needed for the 5-Saturday pays.
    const s = accountStanding(rent(160000), 'rent', TODAY);
    expect([s.label, s.amount, s.needed, s.extra, s.tileNote]).toEqual(['Buffer', 34639, 34639, 5361, 'for 19 Aug']);
    expect(s.bufferText).toContain('$53.61 extra');
    expect(extraBeyondBuffers(rent(160000), ['rent'], TODAY)).toEqual({ total: 5361, names: ['Rent'] });
  });

  it('less than the buffer: what’s there of it, no extra, and not short (paydays send more than usual)', () => {
    const s = accountStanding(rent(130000), 'rent', TODAY);
    expect([s.label, s.amount, s.extra, s.tileNote]).toEqual(['Buffer', 10000, -24639, 'of $346.39']);
    expect(extraBeyondBuffers(rent(130000), ['rent'], TODAY).total).toBe(0);
  });
});
