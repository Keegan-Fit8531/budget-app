import { describe, expect, it } from 'vitest';
import { endHeld, heldNow, resumeHeld } from './held';
import { billTxns, billsBudget } from '../../../../testing/fixtures';
import { unpaidByBalanceDay } from '../../../../engine/balances/estimate';
import { billTracker } from '../../../../engine/balances/billTracker';
import { bills } from '../../../../engine/balances/outflows';
import { billChecks } from '../../../accounts/logic/billCheck';
import type { Budget } from '../../../../core/types';

const { out } = billTxns;

/** Misc bills holds Gem Visa's 21 Nov payment and paid $30 of it on 22 Nov. */
function partPaid(): Budget {
  const b = billsBudget([], { bills: [out('2026-11-22', 3000, 'Gem Visa Smith J 000000123456')] });
  b.accounts.push({ id: 'gem', name: 'Gem Visa', kind: 'external', color: '#000', groupId: 'debt' });
  b.split.push({ accountId: 'gem', amount: 0, mode: 'exact' });
  b.debts = [{
    id: 'gem', name: 'Gem Visa', kind: 'card', rules: 'gem', accountId: 'gem', holdAccountId: 'bills', statementDay: 21,
    plans: [{ id: 'p1', name: 'TV', type: 'interest-free', original: 100000, remaining: 50400, asOf: '2026-10-01', purchaseDate: '2026-10-01', months: 6 }],
    balance: { amount: 50400, asOf: '2026-11-18' },
  }];
  return b;
}

describe('a held debt with several plans is one payment', () => {
  const today = '2026-11-26';
  const pay = (date: string, amount: number) => out(date, amount, 'Gem Visa Smith J 000000123456');
  /** Misc bills holds the 21 Nov payment for three plans; `txns` is what the bank shows. */
  function threePlans(txns: Parameters<typeof billsBudget>[1]): Budget {
    const b = partPaid(), plan = b.debts![0].plans[0];
    b.accountTransactions = billsBudget([], txns, 50000, today).accountTransactions;
    b.balances = { bills: { amount: 50000, asOf: today } };
    b.debts![0].plans.push({ ...plan, id: 'p2', name: 'Sofa', original: 60000, remaining: 60000, months: 12 }, { ...plan, id: 'p3', name: 'Watch', original: 24000, remaining: 24000, months: 12 });
    b.debts![0].balance = { amount: 134400, asOf: '2026-11-18' };
    return b;
  }
  const kept = bills(threePlans({}), 'bills', '2026-11-19', '2026-12-17').filter((o) => o.debtId).reduce((t, o) => t + o.amount, 0);
  const gem = (b: Budget) => billTracker(b, 'bills', today).rows.filter((r) => r.debtId).map((r) => [r.amount, r.status]);

  it('one row for all of it, this pay and the next', () => {
    const t = billTracker(threePlans({}), 'bills', today);
    expect(t.rows.filter((r) => r.debtId).map((r) => [r.name, r.date, r.amount, r.status])).toEqual([['Gem Visa', '2026-11-21', kept, 'due']]);
    expect(t.next.rows.filter((r) => r.debtId)).toHaveLength(1);
  });

  it('paid from Misc bills with more than was kept, then an extra payment nearer the amount from Weekly allowance: paid, and no question', () => {
    const b = threePlans({ bills: [pay('2026-11-24', kept + 5500)], weekly: [pay('2026-11-26', kept - 500)] });
    expect(gem(b)).toEqual([[kept + 5500, 'paid']]); // what was sent, not what was kept
    expect(billTracker(b, 'bills', today)).toMatchObject({ toCome: 0, toMove: [], moves: [], over: [] });
    expect(billChecks(b, today)).toEqual([]);
  });

  it('paid from Misc bills in two goes: one row for both', () => {
    const half = Math.round(kept / 2);
    const b = threePlans({ bills: [pay('2026-11-22', half), pay('2026-11-25', half)] });
    expect(gem(b)).toEqual([[half * 2, 'paid']]);
    expect(billTracker(b, 'bills', today).moves).toEqual([]);
    expect(unpaidByBalanceDay(b, 'bills', today, today)).toBe(0);
    expect(billChecks(b, today)).toEqual([]);
  });

  it('part of it paid from Weekly allowance: only that much is paid, until you say that was all of it', () => {
    const part = Math.round(kept / 2);
    const b = threePlans({ weekly: [pay('2026-11-24', part)] });
    expect(gem(b)).toEqual([[part, 'paid'], [kept - part, 'due']]);
    expect(unpaidByBalanceDay(b, 'bills', today, today)).toBe(kept - part); // later pays count it as still to come too
    const [ask] = billChecks(b, today);
    expect(ask).toMatchObject({ key: 'held|gem|2026-11-21', skip: 'Yes, that paid it' });
    const yes = structuredClone(b);
    yes.billChecks = { [ask.key]: today };
    expect(gem(yes)).toEqual([[kept, 'paid']]);
    expect(billTracker(yes, 'bills', today).toMove.map((m) => m.amount)).toEqual([part]);
    expect(unpaidByBalanceDay(yes, 'bills', today, today)).toBe(0);
  });
});

describe('a held payment this month', () => {
  it('shows what was paid and what is still to send; "No more this month" ends it, and Undo brings it back', () => {
    const b = partPaid();
    const h = heldNow(b, b.debts![0], '2026-11-22')!;
    expect(h).toMatchObject({ date: '2026-11-21', accountId: 'bills', paid: 3000, ended: false });
    expect(h.toCome).toBeGreaterThan(0);

    let d = structuredClone(b);
    endHeld(d, 'gem', h, '2026-11-22');
    d = structuredClone(d);
    expect(heldNow(d, d.debts![0], '2026-11-22')).toMatchObject({ paid: 3000, toCome: 0, ended: true });
    expect(billChecks(d, '2026-11-22')).toEqual([]); // the bill check doesn't ask about the rest

    resumeHeld(d, 'gem', '2026-11-21');
    d = structuredClone(d);
    expect(heldNow(d, d.debts![0], '2026-11-22')).toEqual(h);
  });
});
