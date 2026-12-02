import { describe, expect, it } from 'vitest';
import type { Budget, Txn } from '../core/types';
import { asideSpends } from '../features/accounts/logic/asideSpends';
import { budget } from '../testing/fixtures';
import { asideBought } from './asideBought';
import { billTracker } from './balances/billTracker';
import { asideMaxSaved } from './setAside';

/** Misc bills holding a $30-a-month Haircut (up to $60) and Power; the haircut is bought on the Everyday card. */
function haircutBudget(day: Txn[] = [], bills: Txn[] = []): Budget {
  const b = budget();
  b.accounts.push(
    { id: 'day', name: 'Everyday', kind: 'bank', color: '#000', groupId: 'lifestyle', number: '12-3456-0654321-00' },
    { id: 'bills', name: 'Misc bills', kind: 'bank', color: '#000', groupId: 'needs', number: '12-3456-0654321-54' },
  );
  b.split.push({ accountId: 'bills', amount: 0, mode: 'exact' });
  b.items.push(
    { id: 'power', name: 'Power', amount: 10000, frequency: 'monthly', start: '2026-11-25', accountId: 'bills' },
    { id: 'cut', name: 'Haircut', amount: 3000, frequency: 'monthly', start: '2026-01-01', accountId: 'bills', setAside: true, maxSaved: 6000 },
  );
  b.balances = { bills: { amount: 30000, asOf: '2026-12-02' } };
  b.accountTransactions = { day, bills };
  return b;
}
const cut = (date: string): Txn => ({ date, description: 'Smz*Hair By Card number: 1234', amount: -6000 });
const moved = (date: string, amount = -6000): Txn => ({ date, description: 'To: 12-3456-0654321-00 Debit Transfer 1', amount });

describe('haircuts on a card count against the Haircut money by themselves', () => {
  it('finds the purchase by its shop and empties the Haircut money that day, building back $30 a pay', () => {
    const b = haircutBudget([cut('2026-12-01'), { date: '2026-12-01', description: 'Pak N Save', amount: -6000 }]);
    expect(asideBought(b, b.items[b.items.length - 1]).map((x) => x.txn.description)).toEqual([cut('2026-12-01').description]);
    expect(asideMaxSaved(b, 'bills', '2026-11-30')).toBe(6000);
    expect(asideMaxSaved(b, 'bills', '2026-12-02')).toBe(0);
    expect(asideMaxSaved(b, 'bills', '2026-12-19')).toBe(3000);
    expect(asideSpends(b, 'bills').map((s) => [s.txn.date, s.itemId])).toEqual([['2026-12-01', 'cut']]);
  });

  it("asks to move the money across until a transfer makes up for it (moved first, or after)", () => {
    const owed = haircutBudget([cut('2026-12-01')]);
    expect(billTracker(owed, 'bills', '2026-12-02').toMove.map((m) => [m.row.name, m.to, m.amount])).toEqual([['Haircut', 'day', 6000]]);
    // $60 moved to Everyday four days before: made up already.
    expect(billTracker(haircutBudget([cut('2026-12-01')], [moved('2026-11-27')]), 'bills', '2026-12-02').toMove).toEqual([]);
    // A different amount moved isn't it.
    expect(billTracker(haircutBudget([cut('2026-12-01')], [moved('2026-11-27', -2000)]), 'bills', '2026-12-02').toMove).toHaveLength(1);
  });

  it("a purchase you said wasn't the haircut doesn't count, and one listed once with the transfer you said paid it", () => {
    const no = haircutBudget([cut('2026-12-01')]);
    no.asideSpends = { [`day|-6000|${cut('2026-12-01').description}`]: '' };
    expect(asideMaxSaved(no, 'bills', '2026-12-02')).toBe(6000);
    expect(billTracker(no, 'bills', '2026-12-02').toMove).toEqual([]);

    const both = haircutBudget([cut('2026-12-01')], [moved('2026-12-01')]);
    both.asideSpends = { [`bills|-6000|${moved('2026-12-01').description}`]: 'cut' };
    expect(asideSpends(both, 'bills')).toHaveLength(1);
    expect(billTracker(both, 'bills', '2026-12-02').toMove).toEqual([]);
  });
});
