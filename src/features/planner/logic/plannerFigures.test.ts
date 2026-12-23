import { describe, expect, it } from 'vitest';
import type { Account, Budget } from '../../../core/types';
import { periodContaining, shiftPeriod } from '../../../engine/periods';
import { planFor, type AccountPlan, type PeriodPlan } from '../../../engine/plan';
import type { BalanceResult } from '../../../engine/rebalance';
import { budget, billTxns, billsBudget as miscBills, heldGemBudget } from '../../../testing/fixtures';
import { accountStanding } from '../../accounts/logic/standing';
import { alreadyThere, chartSlices, leftShare, payParts, paydayCards, payNotes, plannerFigures, shortAccounts, topUpSum, viewScale } from './plannerFigures';

// Before the pay of 19 Nov starts, so nothing about it is frozen yet.
const today = '2026-11-10';

/** Pay of $5,000 into Everyday; Bills (Essentials) pays $300 a month and a $1,200 yearly cost due in the 19 Nov pay. */
function billsBudget(): Budget {
  const b = budget();
  b.accounts.push(
    { id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' },
    { id: 'spare', name: 'Spare', kind: 'bank', color: '#000', groupId: 'savings' },
  );
  b.split.push({ accountId: 'bills', amount: 0, mode: 'exact' }, { accountId: 'spare', amount: 0, mode: 'fixed' });
  b.items.push(
    { id: 'power', name: 'Power', amount: 30000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' },
    { id: 'ins', name: 'Insurance', amount: 120000, frequency: 'yearly', start: '2025-11-25', accountId: 'bills' },
  );
  return b;
}
const payOf = (b: Budget) => periodContaining('2026-11-20', b.settings);

describe('viewScale', () => {
  it('shows this pay as it is, or split into weeks by its number of days', () => {
    const p = payOf(budget());
    expect(viewScale('period', p).v(30000)).toBe(30000);
    expect(viewScale('week', p).v(p.days * 1000)).toBe(7000);
    expect(viewScale('fortnight', p).split).toBe(true);
    expect(viewScale('month', p).longRun).toBe(true);
  });
});

describe('payNotes', () => {
  it('says when a yearly cost falls in this pay', () => {
    const b = billsBudget();
    const plan = planFor(b, payOf(b), today);
    const notes = payNotes(b, plan, () => 0, null);
    const bills = notes.find((n) => n.a.account.id === 'bills')!;
    expect(bills.why).toContain('Insurance (yearly, $1,200) falls in this pay');
    expect(notes.some((n) => n.a.account.id === 'everyday')).toBe(false);
  });

  it('gives the reason for an amount set for this pay only: balancing\'s own, else "Adjusted"', () => {
    const b = billsBudget();
    b.overrides = { [payOf(b).start]: { spare: 25000 } };
    const plan = planFor(b, payOf(b), today);
    const why = (last: Parameters<typeof payNotes>[3]) => payNotes(b, plan, () => 0, last).find((n) => n.a.account.id === 'spare')!.why;
    expect(why(null)[0]).toMatch(/^Adjusted for this pay only/);
    const last = { periodStart: payOf(b).start, result: { changes: [{ accountId: 'spare', reason: 'Topped up for a short pay.' }] } as unknown as BalanceResult };
    expect(why(last)).toEqual(['Topped up for a short pay.']);
  });
});

// A plan with just the figures these use.
const acct = (id: string, groupId: string): Account => ({ id, name: id, kind: 'bank', color: '#000', groupId });
const row = (account: Account, funded: number, need = 0) => ({ account, funded, need }) as unknown as AccountPlan;
const fakePlan = (rows: AccountPlan[]) => ({ accounts: rows }) as unknown as PeriodPlan;

describe('paydayCards', () => {
  it('leaves out the pay account and accounts with nothing this pay, but keeps a held debt still owed', () => {
    const b = budget();
    b.debts = [{ id: 'gem', name: 'Gem', kind: 'card', accountId: 'gem', holdAccountId: 'bills', plans: [], balance: { amount: 10000, asOf: today } }];
    const plan = fakePlan([row(b.accounts[0], 90000), row(acct('bills', 'needs'), 5000), row(acct('idle', 'needs'), 0), row(acct('gem', 'debt'), 0)]);
    expect(paydayCards(b, plan).map((a) => a.account.id)).toEqual(['bills', 'gem']);
  });

  it('Month avg and Year: an account sent nothing this pay still has a card when it’s sent money later, so the cards add up to Budgeted', () => {
    const b = billsBudget();
    b.overrides = { [payOf(b).start]: { spare: 0 } };
    b.split.find((l) => l.accountId === 'spare')!.amount = 24000;
    const idsIn = (mode: 'period' | 'month' | 'year') => plannerFigures(b, payOf(b), mode, today, null).cards.map((a) => a.account.id);
    expect(idsIn('period')).toEqual(['bills']);
    for (const mode of ['month', 'year'] as const) {
      expect(idsIn(mode)).toEqual(['bills', 'spare']);
      const f = plannerFigures(b, payOf(b), mode, today, null);
      const cards = f.cards.reduce((t, a) => t + f.v(f.planned!.get(a.account.id)!.sent), 0);
      expect(Math.abs(cards - f.totalBudgeted)).toBeLessThan(10);
    }
  });
});

describe('payParts', () => {
  const slices = [{ label: 'Essentials', color: '#000', value: 30000 }, { label: 'Debt', color: '#000', value: 20000 }];
  it('ends the bar with what is left, so it adds up to the pay', () => {
    const parts = payParts(slices, 4500);
    expect(parts.map((p) => p.label)).toEqual(['Essentials', 'Debt', 'Left']);
    expect(parts.reduce((t, p) => t + p.value, 0)).toBe(54500);
  });
  it('adds nothing when the pay is exactly spent or short', () => {
    expect(payParts(slices, 0)).toEqual(slices);
    expect(payParts(slices, -1200)).toEqual(slices);
  });
});

describe('leftShare', () => {
  it('is the whole-number share of the pay left, and 0 when spent, short or unknown', () => {
    expect(leftShare(4500, 60000)).toBe(8);
    expect(leftShare(0, 60000)).toBe(0);
    expect(leftShare(-200, 60000)).toBe(0);
    expect(leftShare(500, 0)).toBe(0);
  });
});

describe('chartSlices', () => {
  it('counts a held debt under Debt and takes it out of its hold account, so it is counted once', () => {
    const b = budget();
    b.debts = [{ id: 'gem', name: 'Gem', kind: 'card', accountId: 'gem', holdAccountId: 'bills', plans: [] }];
    const plan = fakePlan([row(b.accounts[0], 90000), row(acct('bills', 'needs'), 50000), row(acct('gem', 'debt'), 20000)]);
    const slices = chartSlices(b, plan, (a) => a.funded);
    expect(slices.map((s) => [s.label, s.value])).toEqual([['Essentials', 30000], ['Debt', 20000]]);
  });

  it('puts accounts in no group under Other', () => {
    const b = budget();
    const slices = chartSlices(b, fakePlan([row(acct('x', 'gone'), 1000)]), (a) => a.funded);
    expect(slices).toEqual([{ label: 'Other', color: 'var(--muted)', value: 1000 }]);
  });
});

describe('plannerFigures', () => {
  it('this pay: totals are the plan\'s, and a pay that is short needs balancing', () => {
    const b = billsBudget();
    b.payActuals[payOf(b).start] = 100000; // $1,000: less than the bills
    const f = plannerFigures(b, payOf(b), 'period', today, null);
    expect(f.known).toBe(true);
    expect(f.totalBudgeted).toBe(f.plan.totalSplit);
    expect(f.leftover).toBe(f.plan.leftover);
    expect(f.leftover).toBeLessThan(0);
    expect(f.needsBalance).toBe(true);
    expect(f.canOptimise).toBe(false);
  });

  it('a pay with money over and nothing to balance can be optimised, in this-pay view only', () => {
    const b = billsBudget();
    b.payActuals[payOf(b).start] = 500000;
    const f = plannerFigures(b, payOf(b), 'period', today, null);
    expect(f.needsBalance).toBe(false);
    expect(f.canOptimise).toBe(true);
    expect(plannerFigures(b, payOf(b), 'week', today, null).canOptimise).toBe(false);
    // Under $1 over: nothing worth handing out.
    b.payActuals[payOf(b).start] = 500000 - f.leftover + 50;
    expect(plannerFigures(b, payOf(b), 'period', today, null).canOptimise).toBe(false);
  });

  it('Month avg: a debt held in another account (Gem in Misc bills) isn\'t taken off the leftover twice', () => {
    const b = heldGemBudget();
    b.payActuals[payOf(b).start] = 500000;
    const f = plannerFigures(b, payOf(b), 'month', today, null);
    const gem = f.planned!.get('gem')!.sent;
    expect(gem).toBeGreaterThan(0);
    // What's budgeted is what the ring shows: Gem once, under Debt.
    expect(Math.abs(f.totalBudgeted - f.slices.reduce((t, s) => t + s.value, 0))).toBeLessThan(10);
    expect(Math.abs(f.leftover + f.totalBudgeted - f.v(f.plan.pay))).toBeLessThan(10);
  });

  it('without a payslip, an earlier pay or an expected pay, nothing is known yet', () => {
    const b = billsBudget();
    b.settings.expectedPay = 0;
    const f = plannerFigures(b, payOf(b), 'period', today, null);
    expect(f.known).toBe(false);
    expect(f.estimateWhy).toBe('');
  });
});

describe('shortAccounts', () => {
  it('a debt the bank shows paid enough this pay isn’t short', () => {
    // Payday has passed and sent Gem only $10 (a locked pay), less than its plans need.
    const b = heldGemBudget();
    const now = '2026-11-25';
    const p = periodContaining(now, b.settings);
    b.splitSent = { [p.start]: { gem: 1000 } };
    const short = () => shortAccounts(b, planFor(b, p, now)).map((a) => a.account.id);
    expect(short()).toContain('gem');
    const need = planFor(b, p, now).accounts.find((a) => a.account.id === 'gem')!.need;
    b.debts![0].bankPayments = [{ date: p.start, amount: need - 1, from: 'weekly', counted: 0 }];
    expect(short()).toContain('gem'); // a dollar short still shows
    b.debts![0].bankPayments[0].amount = need;
    expect(short()).not.toContain('gem');
  });
});

describe('alreadyThere', () => {
  it('is Accounts’ Spare: the next payday’s morning bill is in the sum, and others’ money for a bill isn’t yours', () => {
    // Misc bills (exact) pays Internet $50 on the 19th and a $200 phone bill on the 20th, of which Ana pays back $40
    // and Ben $30. Ana's $40 is already in Misc bills beside $60 of your own; Ben's is still in Weekly allowance.
    const now = '2026-12-03';
    const b = miscBills([
      { name: 'Internet', amount: 5000, start: '2026-01-19' },
      { name: 'Phone', amount: 20000, start: '2026-12-20', paidBack: [{ who: 'Ana', amount: 4000 }, { who: 'Ben', amount: 3000 }] },
    ], {
      bills: [billTxns.out('2026-11-19', 5000, 'Internet'), billTxns.fromWeekly('2026-12-01', 4000)],
      weekly: [{ date: '2026-12-01', amount: 4000, description: 'A Smith Phone' }, { date: '2026-12-01', amount: 3000, description: 'B Jones Phone' }],
    }, 10000, now);
    b.split.find((l) => l.accountId === 'bills')!.mode = 'exact';
    const s = accountStanding(b, 'bills', now);
    const next = s.t.next.period;
    const a = planFor(b, next, now).accounts.find((x) => x.account.id === 'bills')!;
    // The 18 Dec pay: $180 of bills (the phone at your $130) + $50 on 19 Jan, before that pay is in, − $60 already there.
    expect([next.start, a.need, a.early, a.funded]).toEqual(['2026-12-18', 18000, 5000, 17000]);
    expect([s.label, s.amount]).toEqual(['Spare', alreadyThere(a)]);
    expect(topUpSum(a, next)).toBe('$180 of bills + $50 on 19 Jan − $60 already there');
    expect(alreadyThere({ ...a, funded: 25000, usual: a.funded })).toBe(6000); // this pay's amount changed by hand
    // The pay after: its own payday's Internet (19 Jan) is in its costs, paid with what the 18 Dec pay kept for it.
    const p = shiftPeriod(next, 1, b.settings);
    const jan = planFor(b, p, now).accounts.find((x) => x.account.id === 'bills')!;
    expect([jan.need, jan.early, jan.funded, alreadyThere(jan)]).toEqual([18000, 5000, 18000, 5000]);
    // Short on payday, payday makes it up; with nothing there or to come early, it's just the bills.
    expect(topUpSum({ ...jan, early: 0, funded: 20000 }, p)).toBe('$180 of bills + $20 short on 19 Jan');
    expect(topUpSum({ ...jan, early: undefined, funded: 18000 }, p)).toBeUndefined();
  });
});

describe('the pay before any payslip', () => {
  it('uses the expected pay from Settings as the estimate, so what’s left shows', () => {
    const b = budget();
    b.payActuals = {};
    b.settings.expectedPay = 300000;
    const f = plannerFigures(b, payOf(b), 'period', today, null);
    expect(f).toMatchObject({ known: true, estimated: true });
    expect(f.estimateWhy).toMatch(/expected pay of \$3,000/);
    b.settings.expectedPay = 0;
    expect(plannerFigures(b, payOf(b), 'period', today, null)).toMatchObject({ known: false, estimated: false });
  });
});

describe('why a pay isn’t balanced by itself', () => {
  it('says the pay is in (not that payday split it) when its pay was typed before payday', () => {
    const b = billsBudget();
    const p = payOf(b);
    b.payActuals[p.start] = 500000;
    expect(plannerFigures(b, p, 'period', today, null).notBalancedWhy).toMatch(/^Its pay is in/);
    expect(plannerFigures(b, p, 'period', '2026-11-25', null).notBalancedWhy).toMatch(/^Payday split this pay/);
  });
});
