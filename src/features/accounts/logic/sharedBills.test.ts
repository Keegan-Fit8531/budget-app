import { describe, expect, it } from 'vitest';
import { sharedBills } from './sharedBills';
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
