import { describe, expect, it } from 'vitest';
import type { SavingsGoal } from '../../../core/types';
import { budget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { projection } from './projection';

// Paydays to come: 19 Nov, 18 Dec, 19 Jan, 19 Feb. $100 a pay goes to the goal, which has $500 in it.
const today = '2026-11-12';
const goal = (more: Partial<SavingsGoal> = {}, perPay = 10000) => {
  const b = budget();
  b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
  if (perPay) b.split.push({ accountId: 'sv', amount: perPay, mode: 'fixed' });
  const g: SavingsGoal = { id: 'g', name: 'Goal', accountId: 'sv', balance: 50000, asOf: today, ...more };
  b.savings = [g];
  return { b, g };
};
const cost = (id: string, amount: number, more = {}) => ({ id, name: id, amount, category: 'Food', ...more });
const look = (more: Partial<SavingsGoal> = {}, perPay?: number, on = today) => {
  const { b, g } = goal(more, perPay);
  return projection(b, [g], on).map((p) => [p.period?.start ?? 'now', p.added, p.paidOut, p.balance]);
};

describe('the savings projection', () => {
  it('starts at what’s saved now, and adds what payday sends at the end of each pay', () => {
    const all = look();
    // The pay under way is already in the balance.
    expect(all.slice(0, 4)).toEqual([['now', 0, 0, 50000], ['2026-10-19', 0, 0, 50000], ['2026-11-19', 10000, 0, 60000], ['2026-12-18', 10000, 0, 70000]]);
    expect(all).toHaveLength(61); // 5 years of pays
  });

  it('takes costs off in the pay they’re due, and stops once nothing more goes in or out', () => {
    const costs = [cost('venue', 30000, { due: '2026-12-20' }), cost('late', 5000, { due: '2026-10-01' }), cost('dress', 9000, { due: '2026-12-01', paid: true, paidOutside: true, paidBy: 'Sam' })];
    // One that's overdue is paid in this pay. One paid by someone else isn't this fund's.
    expect(look({ costs }, 0)).toEqual([['now', 0, 0, 50000], ['2026-10-19', 0, 5000, 45000], ['2026-11-19', 0, 0, 45000], ['2026-12-18', 0, 30000, 15000]]);
  });

  it('stops at a goal’s date, with what has no date of its own paid by then, and goes under $0 when it’s short', () => {
    expect(look({ targetDate: '2027-01-20', costs: [cost('cake', 90000)] }))
      .toEqual([['now', 0, 0, 50000], ['2026-10-19', 0, 0, 50000], ['2026-11-19', 10000, 0, 60000], ['2026-12-18', 10000, 0, 70000], ['2027-01-19', 10000, 90000, -10000]]);
    // Its date has gone by, so payday sends it nothing more: what's there is still shown.
    expect(look({ targetDate: '2026-11-01' })).toEqual([['now', 0, 0, 50000], ['2026-10-19', 0, 0, 50000]]);
  });

  it('counts money expected from others, and what they add each pay', () => {
    const gifts = [{ id: 'x', date: '2026-12-01', amount: 3000, received: false }, { id: 'y', date: '2026-11-01', amount: 7000, received: true }];
    expect(look({ gifts, otherPerPay: 2000, targetDate: '2026-12-19' }).map(([, added]) => added)).toEqual([0, 0, 15000, 12000]);
  });

  it('starts with the paydays since the balance was last updated, but not this one, which is what it adds', () => {
    // Last updated in October's pay. On 20 December, 19 Nov's has been sent, and so has this one's.
    expect(look({}, 10000, '2026-12-20').slice(0, 3)).toEqual([['now', 0, 0, 60000], ['2026-12-18', 10000, 0, 70000], ['2027-01-19', 10000, 0, 80000]]);
  });

  it('has now and this pay for a goal nothing goes in or out of', () => {
    expect(look({ balance: 0 }, 0)).toEqual([['now', 0, 0, 0], ['2026-10-19', 0, 0, 0]]);
  });

  it('adds up from start to end, on a budget with everything in it', () => {
    const b = fullBudget(), goals = b.savings!.filter((g) => !g.kiwisaver);
    for (const set of [goals, ...goals.map((g) => [g])]) {
      const all = projection(b, set, '2026-12-24');
      expect(all[0].balance).toBe(set.reduce((t, g) => t + g.balance, 0));
      all.slice(1).forEach((p, i) => expect(p.balance).toBe(all[i].balance + p.added - p.paidOut));
      expect(all.some((p) => p.paidOut)).toBe(set.some((g) => g.costs?.length));
    }
  });
});
