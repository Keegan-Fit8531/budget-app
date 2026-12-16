import { describe, expect, it } from 'vitest';
import { keptAhead, sharedBills } from './sharedBills';
import type { PaidBackDue } from '../../../engine/paidBack';
import type { Item } from '../../../core/types';

// A made-up $200 phone bill on 5 Dec: Ana pays back $40, Ben $30, Cal $20.
const item: Item = { id: 'phone', name: 'Phone', amount: 20000, frequency: 'monthly', start: '2026-01-05', accountId: 'bills' };
const txn = (amount: number) => ({ date: '2026-12-01', amount, description: 'x' });
const dues: PaidBackDue[] = [
  { item, date: '2026-12-05', who: 'Ana', amount: 4000, seen: { where: 'here', accountId: 'bills', txn: txn(4000) } },
  { item, date: '2026-12-05', who: 'Ben', amount: 3000, seen: { where: 'elsewhere', accountId: 'weekly', txn: txn(3000) } },
  { item, date: '2026-12-05', who: 'Cal', amount: 2000 },
];

describe('a shared bill on the card', () => {
  it('splits the bill into your share and each person’s part, and flags what isn’t in the account', () => {
    const [s] = sharedBills(dues, '2026-12-03');
    expect([s.total, s.yours]).toEqual([20000, 11000]);
    expect(s.people.map((p) => [p.due.who, p.state])).toEqual([['Ana', 'here'], ['Ben', 'moved'], ['Cal', 'missing']]);
    expect(s.flagged).toBe(5000);
  });

  it('money not seen with the bill more than a week off is expected, not missing', () => {
    const [s] = sharedBills(dues, '2026-11-20');
    expect(s.people[2].state).toBe('expected');
    expect(s.flagged).toBe(3000);
  });
});

describe('their money here for a later pay’s bill (kept out of spare)', () => {
  it('only what’s in this account is kept, never more than what’s left after this pay', () => {
    // $100 left after this pay's bills: Ana's $40 for the next bill is hers, so $60 is spare.
    expect(keptAhead(dues, 10000)).toEqual({ dues: [dues[0]], kept: 4000 });
    // This pay's bills used some of it ($25 left): the next payday makes it up, so it isn't short; nothing left, nothing kept.
    expect(keptAhead(dues, 2500).kept).toBe(2500);
    expect(keptAhead(dues, -500).kept).toBe(0);
  });
});
