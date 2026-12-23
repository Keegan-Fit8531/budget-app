import { describe, expect, it, vi } from 'vitest';
import { planFor } from '../../../engine/plan';
import { peopleOf, removeError, removePerson } from './contributions';
import { costGroups, fundCostsDue, projectedAt, removeSpend, savedToday, spendFromGoal, summariseCosts } from './goalcosts';
import { saveGift } from './gifts';
import { forecast } from './savings';
import type { SavingsGoal } from '../../../core/types';
import { budget } from '../../../testing/fixtures';

// The real one, counted.
vi.mock('../../../engine/plan', async (load) => {
  const real = await load<typeof import('../../../engine/plan')>();
  return { ...real, planFor: vi.fn(real.planFor) };
});

describe('savings goals', () => {
  function withGoal(target: number) {
    const b = budget();
    b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'sv', amount: 10000, mode: 'fixed' });
    b.savings = [{ id: 'g', name: 'Goal', accountId: 'sv', balance: 0, asOf: '2026-11-12', target, targetDate: '2027-01-20' }];
    return b;
  }

  it('is on track when the pays left before the date are just enough', () => {
    // 12 Nov → 20 Jan: paydays 19 Nov, 18 Dec, 19 Jan. $100 a pay reaches $300 on the third.
    const b = withGoal(30000);
    const f = forecast(b, b.savings![0], '2026-11-12');
    expect(f.reachedBy).toBe('2027-01-19');
    expect(f.onTrack).toBe(true);
  });

  it('is behind when it needs one more pay than there is', () => {
    const b = withGoal(40000);
    const f = forecast(b, b.savings![0], '2026-11-12');
    expect(f.reachedBy).toBe('2027-02-19');
    expect(f.onTrack).toBe(false);
  });

  it('projects from the pays still to come, not the one already in the balance', () => {
    const b = withGoal(30000);
    b.savings![0].balance = 50000;
    expect(projectedAt(b, b.savings![0], '2026-11-18', '2026-11-12')).toEqual({ amount: 50000, pays: 0 });
    expect(projectedAt(b, b.savings![0], '2026-11-19', '2026-11-12')).toEqual({ amount: 60000, pays: 1 });
  });

  it('a goal dated years away asks what its own account is sent, not for the whole plan of every pay until then', () => {
    // 400 whole plans hung the app for good: the goal was saved, so every open hung again.
    const b = withGoal(30000);
    Object.assign(b.savings![0], { targetDate: '2060-01-20', costs: [{ id: 'c', name: 'Roof', amount: 900000 }] });
    vi.mocked(planFor).mockClear();
    expect(summariseCosts(b, b.savings![0], '2026-11-12').byTarget).toBe(399 * 10000);
    expect(planFor).not.toHaveBeenCalled();
  });

  it('a payday that has passed since the balance was updated still counts', () => {
    // $0 saved on 12 Nov, $100 a pay: 19 Nov, 18 Dec and 19 Jan make $300 by 20 Jan.
    const b = withGoal(30000);
    const g = b.savings![0];
    expect(projectedAt(b, g, '2027-01-20', '2026-11-12').amount).toBe(30000);
    // After the 19 Nov payday, with the balance not updated yet: the same, not a pay short.
    expect(projectedAt(b, g, '2027-01-20', '2026-11-25')).toEqual({ amount: 30000, pays: 3 });
    expect(forecast(b, g, '2026-11-25')).toMatchObject({ onTrack: true, reachedBy: '2027-01-19', projected: 30000, periodsLeft: 2 });
    // Once it's updated (that payday's $100 is in it), the pay isn't added a second time.
    g.balance = 10000; g.asOf = '2026-11-25';
    expect(projectedAt(b, g, '2027-01-20', '2026-11-25')).toEqual({ amount: 30000, pays: 2 });
    expect(forecast(b, g, '2026-11-25')).toMatchObject({ onTrack: true, reachedBy: '2027-01-19', projected: 30000 });
  });

  it('counts extra sent for one pay only (Optimise) in the forecast', () => {
    // $100 a pay, plus $100 extra in the 18 Dec pay: $400 by 19 Jan instead of $300.
    const b = withGoal(40000);
    b.overrides = { '2026-12-18': { sv: 20000 } };
    const f = forecast(b, b.savings![0], '2026-11-12');
    expect(f).toMatchObject({ reachedBy: '2027-01-19', onTrack: true, projected: 40000 });
  });
});

describe('spending from a goal, and undoing it', () => {
  // $100 saved as at 1 Nov; $100 goes to it each payday (fixed).
  const setup = () => {
    const b = budget();
    b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'sv', amount: 10000, mode: 'fixed' });
    const g: SavingsGoal = { id: 'g', name: 'G', accountId: 'sv', balance: 10000, asOf: '2026-11-01', costs: [{ id: 'c', name: 'C', amount: 50000, category: 'x' }] };
    b.savings = [g];
    return { b, g };
  };

  it('can put the money back', () => {
    const { b, g } = setup();
    spendFromGoal(b, g, { id: 's', amount: 4000, date: '2026-11-12' }, { costId: 'c' }, '2026-11-12');
    removeSpend(b, g, 'c', 's', true, '2026-11-12');
    expect(g.balance).toBe(10000);
  });

  it('can leave the balance alone (e.g. the spend was more than was saved)', () => {
    const { b, g } = setup();
    spendFromGoal(b, g, { id: 's', amount: 30000, date: '2026-11-12' }, { costId: 'c' }, '2026-11-12');
    expect(g.balance).toBe(0);
    removeSpend(b, g, 'c', 's', false, '2026-11-12');
    expect(g.balance).toBe(0);
    expect(g.costs?.[0].spends).toEqual([]);
  });

  it("a spend dated ahead doesn't date the balance ahead (the paydays before it would stop counting)", () => {
    const { b, g } = setup();
    spendFromGoal(b, g, { id: 's', amount: 1000, date: '2026-12-25' }, { costId: 'c' }, '2026-11-12');
    expect(g).toMatchObject({ balance: 9000, asOf: '2026-11-12' });
  });

  it("keeps the paydays since the balance was last updated: only what's spent comes off", () => {
    // On 25 Nov the fund has the $100 saved and the 19 Nov payday's $100 in it.
    const { b, g } = setup();
    expect(savedToday(b, g, '2026-11-25')).toBe(20000);
    spendFromGoal(b, g, { id: 's', amount: 5000, date: '2026-11-25' }, { costId: 'c' }, '2026-11-25');
    expect(g).toMatchObject({ balance: 15000, asOf: '2026-11-25' });
    expect(projectedAt(b, g, '2026-12-20', '2026-11-25').amount).toBe(25000); // and 18 Dec's on top
    removeSpend(b, g, 'c', 's', true, '2026-11-25');
    expect(savedToday(b, g, '2026-11-25')).toBe(20000);
  });

  it('money in or out keeps them too', () => {
    const { b, g } = setup();
    saveGift(b, 'g', { id: 'x', amount: 2500, date: '2026-11-25', received: true }, undefined, '2026-11-25');
    expect(g).toMatchObject({ balance: 22500, asOf: '2026-11-25' });
  });
});

describe('a goal’s costs by category', () => {
  it('add up to the total: a cost that went over counts what was spent, in both', () => {
    const b = budget();
    const g: SavingsGoal = { id: 'g', name: 'Party', accountId: 'sv', balance: 50000, asOf: '2026-11-12', costs: [
      { id: 'a', name: 'Cake', amount: 20000, category: 'Food', spends: [{ id: 's', date: '2026-11-01', amount: 26000 }] },
      { id: 'b', name: 'Drinks', amount: 10000, category: 'Food' },
      { id: 'c', name: 'Band', amount: 30000, category: 'Music', due: '2027-02-01' },
    ] };
    b.savings = [g];
    b.costCategories = ['Music', 'Food'];
    const s = summariseCosts(b, g, '2026-11-12');
    const groups = costGroups(b, g, s.checks);
    expect(groups.map((x) => [x.cat, x.total, x.left])).toEqual([['Music', 30000, 30000], ['Food', 36000, 10000]]);
    expect(groups.reduce((t, x) => t + x.total, 0)).toBe(s.total);
    expect(groups.reduce((t, x) => t + x.left, 0)).toBe(s.toPay);
    expect(groups[1].done.map((c) => c.name)).toEqual(['Cake']);
    // Each cost is in the list once: with what's left to pay, or with what's paid.
    expect(groups.flatMap((x) => [...x.open.map((c) => c.cost.id), ...x.done.map((c) => c.id)]).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('removing someone from a goal', () => {
  const goal = (): SavingsGoal => ({ id: 'g', name: 'Party', accountId: 'sv', balance: 0, asOf: '2026-11-12', people: ['You', 'Sam', 'Lee', 'Ana'],
    gifts: [{ id: 'x', date: '2026-11-01', amount: 5000, person: 'Sam', received: true }],
    costs: [{ id: 'c', name: 'Cake', amount: 20000, category: 'Food', paid: true, paidOutside: true, paidBy: 'Lee' }] });
  it('says why it can’t, when something is recorded for them, and leaves them there', () => {
    for (const [name, why] of [['Sam', /^Sam has entries in Money in and out/], ['Lee', /^Lee paid for Cake/]] as const) {
      const g = goal();
      expect(removeError(g, name)).toMatch(why);
      expect(removePerson(g, name)).toBe(false);
      expect(peopleOf(g)).toContain(name);
    }
    const g = goal();
    expect(removeError(g, 'Ana')).toBe('');
    expect(removePerson(g, 'Ana')).toBe(true);
    expect(peopleOf(g)).not.toContain('Ana');
  });
});

describe('fundCostsDue: what the projection takes off a goal', () => {
  const goal: SavingsGoal = { id: 'w', name: 'Party', accountId: 'p', balance: 500000, asOf: '2026-11-01', targetDate: '2027-02-20', costs: [
    { id: 'a', name: 'Venue', amount: 300000, category: 'Venue', due: '2026-12-10' },
    { id: 'b', name: 'Cake', amount: 50000, category: 'Food' }, // no date: by the target date
    { id: 'c', name: 'Dress', amount: 80000, category: 'Attire', paidOutside: true, due: '2026-12-01' }, // not from the fund
    { id: 'd', name: 'Band', amount: 90000, category: 'Music', due: '2026-12-05', spends: [{ id: 's', amount: 40000, date: '2026-11-20' }] },
    { id: 'e', name: 'Flowers', amount: 20000, category: 'Decor', due: '2026-10-01' }, // overdue
  ] };
  it('counts costs due in the pay, what’s left on part-paid ones, by the target date when undated, never ones paid outside', () => {
    expect(fundCostsDue(goal, '2026-11-19', '2026-12-17')).toBe(300000 + 50000);
    expect(fundCostsDue(goal, '2027-02-19', '2027-03-18')).toBe(50000);
  });
  it('the first pay also takes overdue ones', () => {
    expect(fundCostsDue(goal, '2026-11-19', '2026-12-17', true)).toBe(300000 + 50000 + 20000);
  });
});
