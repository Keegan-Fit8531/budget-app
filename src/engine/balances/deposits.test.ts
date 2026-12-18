import { describe, expect, it } from 'vitest';
import { estimateBalance, forecastBalances } from './estimate';
import { billTracker } from './billTracker';
import { depositFor, depositPending } from './deposits';
import { runStart } from './runs';
import { freezePaySplit } from './freeze';
import { periodContaining, shiftPeriod } from '../periods';
import { setBalance } from '../../features/accounts/logic/history';
import { budget } from '../../testing/fixtures';

// `depositPending`: a balance dated on payday that doesn't have payday's deposit in it yet. Every projection and the
// bill tracker ask it, so they agree (balances.test.ts → "payday morning before the deposit lands" has the rest).
describe('payday’s deposit landed, then that day’s bills left', () => {
  const today = '2026-11-19'; // a Thursday payday
  function storage() {
    // Allowance storage, Level amount: $200 moved to the weekly allowance every Thursday. $150 left the day before payday.
    const b = budget();
    b.accounts.push({ id: 'store', name: 'Allowance storage', kind: 'bank', color: '#000', groupId: 'lifestyle' });
    b.split.push({ accountId: 'store', amount: 0, mode: 'smooth' });
    b.items.push({ id: 'wa', name: 'Weekly allowance', amount: 20000, frequency: 'weekly', start: '2026-01-01', accountId: 'store' });
    setBalance(b, 'store', 15000, '2026-11-18', 'h1');
    return b;
  }

  it('is in: the Planner’s end, Next 6 pays, the Level amount and the tracker count it once', () => {
    const b = storage();
    const p = periodContaining(today, b.settings);
    const next = shiftPeriod(p, 1, b.settings);
    // The payslip is in, so payday's split is locked: what it sent is kept (`splitSent`).
    b.payActuals[p.start] = 500000;
    freezePaySplit(b, p, today);
    const sent = depositFor(b, 'store', p, today);
    const nextBefore = depositFor(b, 'store', next, today);
    // Payday sent its amount, then today's $200 left; the bank shows the balance but not the line yet.
    const bal = 15000 + sent - 20000;
    setBalance(b, 'store', bal, today, 'h2');
    expect(depositPending(b, 'store', b.balances!.store, today)).toBe(false);
    const end = bal - 4 * 20000; // four more Thursdays in this pay
    expect(estimateBalance(b, 'store', p.end, today)).toBe(end);
    expect(forecastBalances(b, 'store', 1, today)[0]).toMatchObject({ deposit: 0, end });
    expect(runStart(b, 'store', today, true).bal).toBe(bal);
    // The next pay sends what it did before the balance came in: not less by a deposit counted twice.
    expect(depositFor(b, 'store', next, today)).toBe(nextBefore);
    const t = billTracker(b, 'store', today);
    expect([t.pending, t.paid, t.spare]).toEqual([0, 20000, end]);
    // $30 spent after it landed (no line yet) leaves it in.
    setBalance(b, 'store', bal - 3000, today, 'h2');
    expect(depositPending(b, 'store', b.balances!.store, today)).toBe(false);
  });

  it('the bank’s lines out that day are added back', () => {
    const b = storage();
    const sent = depositFor(b, 'store', periodContaining(today, b.settings), today);
    b.accountTransactions = { store: [{ date: today, amount: -20000, description: 'Weekly allowance' }] };
    setBalance(b, 'store', 15000 + sent - 20000, today, 'h2');
    expect(depositPending(b, 'store', b.balances!.store, today)).toBe(false);
    // Not in yet: only the transfer has left.
    setBalance(b, 'store', 15000 - 20000, today, 'h2');
    expect(depositPending(b, 'store', b.balances!.store, today)).toBe(true);
  });

  it('bills bigger than the deposit: in only when the balance is up by it, or by it less them', () => {
    // Bills, $100 fixed; Power $150 comes out on payday. $500 in it the day before.
    const b = budget();
    b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'bills', amount: 10000, mode: 'fixed' });
    b.items.push({ id: 'power', name: 'Power', amount: 15000, frequency: 'monthly', start: '2026-01-19', accountId: 'bills' });
    setBalance(b, 'bills', 50000, '2026-11-18', 'h1');
    const pending = (amount: number) => {
      setBalance(b, 'bills', amount, today, 'h2');
      return depositPending(b, 'bills', b.balances!.bills, today);
    };
    // Nothing yet, Power out, both, the deposit alone.
    expect([50000, 35000, 45000, 60000].map(pending)).toEqual([true, true, false, false]);
  });
});
