import { describe, expect, it } from 'vitest';
import type { Budget, Debt } from '../../../core/types';
import { periodContaining } from '../../../engine/periods';
import { debt, debtBudget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { debtPay } from './amounts';
import { planList } from './planList';
import { debtSchedules } from './schedule';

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
