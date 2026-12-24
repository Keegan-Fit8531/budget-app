import { describe, expect, it } from 'vitest';
import type { Budget, GoalCost, SavingsGoal } from '../../../core/types';
import { budget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { costDates } from './costDates';
import { costTotal, leftOn, spentOn, summariseCosts } from './goalcosts';

const today = '2026-12-24';
const party = (costs: Partial<GoalCost>[]): [Budget, SavingsGoal] => {
  const b = budget();
  const g: SavingsGoal = { id: 'g', name: 'Party', accountId: 'sv', balance: 50000, asOf: today, targetDate: '2027-03-20',
    costs: costs.map((c, i) => ({ id: `c${i}`, name: `Cost ${i}`, amount: 10000, category: 'Food', ...c })) };
  b.savings = [g];
  return [b, g];
};
const listOf = ([b, g]: [Budget, SavingsGoal]) => costDates(g, summariseCosts(b, g, today).checks);
const sum = (n: number[]) => n.reduce((t, x) => t + x, 0);

describe('a goal’s costs by when they’re paid', () => {
  it('has every cost once, adding up to what’s to pay and what’s paid', () => {
    const full = fullBudget();
    for (const [b, g] of [[full, full.savings![0]], party([
      { due: '2027-02-01' }, { due: '2026-12-01' }, {}, { due: '2027-02-01', spends: [{ id: 's', amount: 4000, date: '2026-12-02' }] },
      { spends: [{ id: 't', amount: 12500, date: '2026-12-03' }] }, { paid: true, paidOn: '2026-11-01' }, { paid: true, paidOutside: true, paidBy: 'Sam' },
    ])] as const) {
      const s = summariseCosts(b, g, today), l = costDates(g, s.checks), open = [...l.months.flatMap((m) => m.costs), ...l.undated].map((c) => c.cost);
      expect([...open, ...l.done.map((d) => d.cost)].map((c) => c.id).sort()).toEqual(g.costs!.map((c) => c.id).sort());
      expect(sum(open.map(leftOn))).toBe(s.toPay);
      expect(sum(l.months.map((m) => m.left)) + sum(l.undated.map((c) => leftOn(c.cost)))).toBe(s.toPay);
      expect(sum(l.done.map((d) => costTotal(d.cost))) + sum(open.map(spentOn))).toBe(s.paid);
    }
  });

  it('is what’s to pay by month, soonest first, then what has no date, then what’s paid, latest first', () => {
    const l = listOf(party([
      { name: 'Band', due: '2027-02-12' }, { name: 'Chairs' }, { name: 'Venue', due: '2027-01-15' }, { name: 'Cake', due: '2027-01-04' }, { name: 'Late', due: '2026-12-09' },
      { name: 'Rings', paid: true, paidOn: '2026-02-24' }, { name: 'Invites', paid: true, paidOn: '2026-12-01' }, { name: 'Shoes', paid: true }, { name: 'Tie', spends: [{ id: 's', amount: 10000, date: '2026-11-19' }] },
    ]));
    expect(l.months.map((m) => [m.key, ...m.costs.map((c) => `${c.date.slice(8)} ${c.cost.name}`)])).toEqual([['2026-12', '09 Late'], ['2027-01', '04 Cake', '15 Venue'], ['2027-02', '12 Band']]);
    expect(l.undated.map((c) => c.cost.name)).toEqual(['Chairs']);
    expect(l.done.map((d) => [d.cost.name, d.date])).toEqual([['Invites', '2026-12-01'], ['Tie', '2026-11-19'], ['Rings', '2026-02-24'], ['Shoes', undefined]]);
  });

  it('says how one was paid only when most were paid some other way', () => {
    const us = { paid: true, paidOutside: true, paidBy: 'Us' }, fund = { paid: true };
    const how = (costs: Partial<GoalCost>[]) => listOf(party(costs)).done.map((d) => d.how);
    expect(how([us, us, us, { paid: true, paidOutside: true, paidSplit: [{ person: 'Us', amount: 6000 }, { person: 'Ana', amount: 4000 }] }, fund])).toEqual([undefined, undefined, undefined, 'by Us $60 + Ana $40', 'from the fund']);
    expect(how([fund, fund, fund, us])).toEqual([undefined, undefined, undefined, 'by Us']);
    // No way that most were paid: each says.
    expect(how([us, fund])).toEqual(['by Us', 'from the fund']);
    expect(how([us])).toEqual(['by Us']);
  });
});
