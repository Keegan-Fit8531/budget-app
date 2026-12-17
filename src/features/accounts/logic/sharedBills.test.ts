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
const people = (ds: PaidBackDue[], today: string, own: number) => sharedBills(ds, today, own)[0].people.map((p) => [p.due.who, p.state, p.flag]);

describe('a shared bill on the card', () => {
  it('splits the bill into your share and each person’s part, and flags what isn’t in the account', () => {
    const [s] = sharedBills(dues, '2026-12-03', -1000);
    expect([s.total, s.yours]).toEqual([20000, 11000]);
    expect(people(dues, '2026-12-03', -1000)).toEqual([['Ana', 'here', undefined], ['Ben', 'moved', 'move'], ['Cal', 'missing', 'short']]);
  });

  it('money not seen with the bill more than a week off is expected, not missing', () => {
    expect(people(dues, '2026-11-20', -1000)[2]).toEqual(['Cal', 'expected', undefined]);
  });

  it('missing, with the account’s own money enough to pay the bill until it comes: not short, so not red', () => {
    expect(people(dues, '2026-12-03', 0)[2]).toEqual(['Cal', 'missing', 'covered']);
  });

  it('someone who pays a week after the bill isn’t missing before then; red only if the account can’t pay the bill without it', () => {
    const late = [{ ...dues[2], usual: '2026-12-12' }];
    expect(people(late, '2026-12-03', 500)).toEqual([['Cal', 'expected', undefined]]);
    expect(people(late, '2026-12-03', -500)).toEqual([['Cal', 'expected', 'short']]);
    expect(people(late, '2026-12-12', 500)).toEqual([['Cal', 'expected', undefined]]);
    expect(people(late, '2026-12-13', 500)).toEqual([['Cal', 'missing', 'covered']]);
  });

  it('you said it’s been sent: not flagged while the bank catches up', () => {
    expect(people([{ ...dues[2], sent: '2026-12-03' }], '2026-12-04', -1000)).toEqual([['Cal', 'sent', undefined]]);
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
