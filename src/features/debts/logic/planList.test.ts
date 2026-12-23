import { describe, expect, it } from 'vitest';
import { fmtShort } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Budget, Debt, DebtPlan } from '../../../core/types';
import { periodContaining } from '../../../engine/periods';
import { debt, debtBudget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { debtPay } from './amounts';
import { planList, planSays } from './planList';
import { debtSchedules, type Payment, type PlanSchedule } from './schedule';

const today = '2026-11-12';
const listOf = (b: Budget, d: Debt, on = today, from = periodContaining(on, b.settings).start) => planList(debtSchedules(d, b.settings, debtPay(b, d)), from, on, d.rules === 'gem');
const inList = (l: ReturnType<typeof listOf>) => [...l.days.flatMap(([, lines]) => lines.map((x) => x.plan)), ...l.rest];

describe('a debt’s plans', () => {
  it('has every plan once, adding up to what they were bought for and what’s left on them', () => {
    for (const [b, on] of [[debtBudget(), today], [fullBudget(), '2026-12-19']] as const) {
      for (const d of b.debts!) {
        const list = listOf(b, d, on), plans = inList(list);
        expect(plans.map((p) => p.id).sort(), d.name).toEqual(d.plans.map((p) => p.id).sort());
        expect(list.total).toBe(d.plans.reduce((t, p) => t + p.original, 0));
        expect(list.total - list.paid).toBe(d.plans.reduce((t, p) => t + p.remaining, 0));
      }
    }
  });

  it('is by the day each is next paid, soonest first, with how much and which instalment it is', () => {
    const b = debtBudget(), d = debt(b, 'afterpay');
    d.plans.push({ ...d.plans[0], id: 'ap-3', name: 'Harbour Books', remaining: 1500, instalments: [{ date: '2026-11-14', amount: 750, label: '3 of 4' }, { date: '2026-11-28', amount: 750, label: '4 of 4' }] });
    expect(listOf(b, d).days.map(([day, lines]) => [day, lines.map((x) => [x.plan.name, x.amount, x.label])])).toEqual([
      ['2026-11-14', [['Harbour Books', 750, '3 of 4']]],
      ['2026-11-19', [['Spotlight NZ', 1100, '4 of 4'], ['FreshChoice', 617, '3 of 4']]],
    ]);
  });

  it('puts a plan with nothing left to pay in a group of its own', () => {
    const b = debtBudget(), d = debt(b, 'afterpay');
    d.plans[0].remaining = 0;
    const list = listOf(b, d);
    expect(list.rest.map((p) => p.name)).toEqual(['Spotlight NZ']);
    expect(list.days.flatMap(([, lines]) => lines.map((x) => x.plan.name))).toEqual(['FreshChoice']);
  });

  it('looking at a later pay, shows each as it will be then', () => {
    const b = debtBudget();
    const list = listOf(b, debt(b, 'afterpay'), today, '2026-11-20');
    expect(list.days.map(([day, lines]) => [day, lines.map((x) => [x.plan.name, x.plan.remaining])])).toEqual([['2026-12-03', [['FreshChoice', 616]]]]);
    expect(list.rest.map((p) => p.name)).toEqual(['Spotlight NZ']);
  });
});

describe('a plan’s pop-up', () => {
  const says = (b: Budget, d: Debt, id: string, on = today) => planSays(debtSchedules(d, b.settings, debtPay(b, d)).find((s) => s.plan.id === id)!, periodContaining(on, b.settings).start, on, d.rules === 'gem');

  it('says the same next payment as the list, for every plan', () => {
    for (const [b, on] of [[debtBudget(), today], [fullBudget(), '2026-12-19']] as const) {
      for (const d of b.debts!) {
        const list = listOf(b, d, on);
        for (const [day, lines] of list.days) for (const x of lines) expect(says(b, d, x.plan.id, on).toPay, `${d.name}: ${x.plan.name}`).toContain(`next ${cash(x.amount)} on ${fmtShort(day)}`);
        for (const p of list.rest.filter((x) => x.remaining === 0)) expect(says(b, d, p.id, on).toPay).toBe('Nothing left to pay.');
      }
    }
  });

  it('says what’s paid of it, how long is left and when it’s paid off', () => {
    const plan: DebtPlan = { id: 'p', name: 'Couch', type: 'interest-free', months: 6, original: 120000, remaining: 80000, asOf: today, purchaseDate: '2026-09-10', ends: '2027-03-10' };
    const s: PlanSchedule = { plan, deadline: '2027-03-10', interest: 0, paidOffBy: '2027-01-19', payments: [['2026-11-19', 40000, 40000], ['2027-01-19', 40000, 0]].map(([date, amount, after]) => ({ date, amount, after, debtId: 'd', planId: 'p' }) as Payment) };
    expect(planSays(s, '2026-10-20', today, false)).toEqual({ done: '$400 of $1,200 paid, 4 of 6 months left', toPay: '2 payments, next $400 on 19 Nov. Paid off by 19 Jan 2027, before interest-free ends 10 Mar 2027.' });
    // From the next pay on, the first payment is behind you.
    expect(planSays(s, '2026-11-20', today, false).toPay).toBe('1 payment, next $400 on 19 Jan. Paid off by 19 Jan 2027, before interest-free ends 10 Mar 2027.');
    // Never “before” a day it misses, and what that costs.
    expect(planSays({ ...s, deadline: '2026-12-10', interest: 1250 }, '2026-10-20', today, false).toPay).toBe('2 payments, next $400 on 19 Nov. Paid off by 19 Jan 2027. Interest-free ends 10 Dec 2026. About $12.50 interest.');
    // Afterpay has instalments, not months.
    expect(planSays({ ...s, plan: { ...plan, type: 'afterpay', months: undefined, ends: undefined } }, '2026-10-20', today, false)).toEqual({ done: '$400 of $1,200 paid', toPay: '2 payments, next $400 on 19 Nov. Paid off by 19 Jan 2027.' });
    expect(planSays({ ...s, plan: { ...plan, remaining: 0 }, payments: [] }, '2026-10-20', today, false).toPay).toBe('Nothing left to pay.');
    // A plan nothing is sent for has a warning of its own instead.
    expect(planSays({ ...s, payments: [], warning: 'Nothing is sent for this.' }, '2026-10-20', today, false).toPay).toBe('');
  });
});
