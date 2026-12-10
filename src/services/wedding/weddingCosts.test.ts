import { describe, expect, it } from 'vitest';
import { applyChanges, checkChanges, fingerprint, guessWeddingGoal, weddingCopy, type WeddingOp } from './weddingCosts';
import type { Budget, GoalCost } from '../../core/types';
import { budget } from '../../testing/fixtures';

// A made-up wedding fund: $5,000 saved on 1 Dec, nothing sent from pay, with three costs.
const TODAY = '2026-12-01';
function wedding(costs: GoalCost[] = [
  { id: 'venue', name: 'Hall hire', amount: 200000, category: 'Venue and hire', due: '2027-01-10' },
  { id: 'cake', name: 'Cake', amount: 45000, category: 'Food and drink', paid: true, paidOn: '2026-11-20' },
  { id: 'suit', name: 'Suit', amount: 80000, category: 'Attire', paid: true, paidOutside: true, paidSplit: [{ person: 'Me', amount: 50000 }, { person: 'Robin', amount: 30000 }], paidOn: '2026-11-02' },
]): Budget {
  const b = budget();
  b.accounts.push({ id: 'wf', name: 'Wedding fund', kind: 'bank', color: '#000', groupId: 'savings' });
  b.savings = [
    { id: 'ks', name: 'KiwiSaver', accountId: 'wf', balance: 0, asOf: TODAY, kiwisaver: true },
    { id: 'w', name: 'Our wedding', accountId: 'wf', balance: 500000, asOf: TODAY, target: 1500000, targetDate: '2027-02-20', people: ['Me', 'Robin'], costs },
  ];
  return b;
}
const goal = (b: Budget) => b.savings!.find((g) => g.id === 'w')!;
const cost = (b: Budget, id: string) => goal(b).costs!.find((c) => c.id === id);
const op = (id: string, kind: WeddingOp['op'], fields: WeddingOp['fields'] = {}, at = '2026-12-01T09:00:00.000001+00:00'): WeddingOp => ({ id, op: kind, fields, at });
function apply(b: Budget, ops: WeddingOp[]) {
  const checked = checkChanges(goal(b), ops);
  applyChanges(b, 'w', checked.make, TODAY);
  return checked;
}

describe('changes from the wedding planner', () => {
  it('adds a cost as the cost pop-up would, and reports it made', () => {
    const b = wedding();
    const c = apply(b, [op('c_new', 'add', { name: 'Flowers', amount: 60000, category: 'Flowers', due: '2027-02-01', pay: 'no' })]);
    expect(cost(b, 'c_new')).toMatchObject({ name: 'Flowers', amount: 60000, category: 'Flowers', due: '2027-02-01' });
    expect(cost(b, 'c_new')!.paid).toBeUndefined();
    expect(b.costCategories).toContain('Flowers');
    expect(c.acks).toEqual([{ id: 'c_new', at: '2026-12-01T09:00:00.000001+00:00' }]);
    expect(c.done).toEqual(['added Flowers']);
    expect(goal(b).balance).toBe(500000);
  });

  it('paying from the fund takes it off the saved balance, and undoing it puts it back', () => {
    const b = wedding();
    apply(b, [op('venue', 'edit', { pay: 'fund' })]);
    expect(cost(b, 'venue')).toMatchObject({ paid: true, paidOn: TODAY });
    expect(cost(b, 'venue')!.due).toBeUndefined();
    expect(goal(b).balance).toBe(300000);
    apply(b, [op('venue', 'edit', { pay: 'no', paidOn: null })]);
    expect(cost(b, 'venue')!.paid).toBeUndefined();
    expect(goal(b).balance).toBe(500000);
  });

  it('a paid cost whose amount changes takes only the difference from the fund', () => {
    const b = wedding();
    apply(b, [op('cake', 'edit', { amount: 50000 })]);
    expect(goal(b).balance).toBe(495000);
  });

  it('paid with other money records who paid, and leaves the saved balance alone', () => {
    const b = wedding();
    apply(b, [op('venue', 'edit', { pay: 'outside', paidBy: 'Alex', paidOn: '2026-11-30' })]);
    expect(cost(b, 'venue')).toMatchObject({ paid: true, paidOutside: true, paidBy: 'Alex', paidOn: '2026-11-30' });
    expect(goal(b).people).toContain('Alex');
    expect(goal(b).balance).toBe(500000);
  });

  it('keeps a cost split between people when no one new is named', () => {
    const b = wedding();
    apply(b, [op('suit', 'edit', { name: 'Suit and shoes', paidBy: null })]);
    expect(cost(b, 'suit')).toMatchObject({ name: 'Suit and shoes', paidOutside: true, paidSplit: [{ person: 'Me', amount: 50000 }, { person: 'Robin', amount: 30000 }] });
    apply(b, [op('suit', 'edit', { paidBy: 'Robin' })]);
    expect(cost(b, 'suit')).toMatchObject({ paidBy: 'Robin' });
    expect(cost(b, 'suit')!.paidSplit).toBeUndefined();
  });

  it('a date set to nothing clears it, and an empty name keeps the old one', () => {
    const b = wedding();
    apply(b, [op('venue', 'edit', { due: null, name: '  ' })]);
    expect(cost(b, 'venue')!.due).toBeUndefined();
    expect(cost(b, 'venue')!.name).toBe('Hall hire');
  });

  it('removes a cost, keeping the saved balance as it is', () => {
    const b = wedding();
    const c = apply(b, [op('cake', 'delete')]);
    expect(cost(b, 'cake')).toBeUndefined();
    expect(goal(b).balance).toBe(500000);
    expect(c.done).toEqual(['removed Cake']);
  });

  it('a change to a cost already deleted here is reported done, and makes nothing', () => {
    const b = wedding();
    const c = apply(b, [op('gone', 'edit', { amount: 100 }), op('gone2', 'delete')]);
    expect(goal(b).costs).toHaveLength(3);
    expect(c.acks.map((a) => a.id)).toEqual(['gone', 'gone2']);
    expect(c.done).toEqual([]);
  });

  it('a new cost with no amount waits in the planner (not reported done)', () => {
    const b = wedding();
    const c = apply(b, [op('c_x', 'add', { name: 'Band', amount: 0 }), op('c_y', 'add', { amount: 500 })]);
    expect(goal(b).costs).toHaveLength(3);
    expect(c.acks).toEqual([]);
    expect(c.problems).toEqual(['Band needs an amount over $0.', 'A new cost has no name.']);
  });

  it('making the same change twice changes nothing more (a change made but not yet reported back)', () => {
    const b = wedding();
    const change = [op('c_new', 'add', { name: 'Hats', amount: 9000, pay: 'fund' })];
    apply(b, change);
    const once = structuredClone(goal(b));
    apply(b, change);
    expect(goal(b)).toEqual(once);
    expect(goal(b).balance).toBe(491000);
  });
});

describe('the copy the planner is sent', () => {
  it('has each cost with what was spent on it, the fund, its people and the categories', () => {
    const b = wedding();
    goal(b).costs![0].spends = [{ id: 's1', amount: 20000, date: '2026-11-25' }];
    const copy = weddingCopy(b, goal(b), TODAY);
    expect(copy.costs[0]).toEqual({ id: 'venue', name: 'Hall hire', amount: 200000, category: 'Venue and hire', due: '2027-01-10', paid: false, paidOutside: false, spent: 20000 });
    expect(copy.costs[2]).toMatchObject({ paidSplit: [{ person: 'Me', amount: 50000 }, { person: 'Robin', amount: 30000 }] });
    expect(copy.goal).toEqual({ name: 'Our wedding', saved: 500000, target: 1500000, targetDate: '2027-02-20' });
    expect(copy.people).toEqual(['Me', 'Robin']);
    expect(copy.categories).toContain('Attire');
  });

  it('leaves out a cost whose id the planner can’t keep', () => {
    const b = wedding();
    goal(b).costs![0].id = 'has space';
    expect(weddingCopy(b, goal(b), TODAY).costs.map((c) => c.id)).toEqual(['cake', 'suit']);
  });

  it('a copy’s fingerprint changes with any change', () => {
    const b = wedding();
    const before = fingerprint(weddingCopy(b, goal(b), TODAY));
    expect(fingerprint(weddingCopy(b, goal(b), TODAY))).toBe(before);
    goal(b).costs![1].name = 'Cakes';
    expect(fingerprint(weddingCopy(b, goal(b), TODAY))).not.toBe(before);
  });

  it('guesses the wedding goal by name, never KiwiSaver', () => {
    const b = wedding();
    expect(guessWeddingGoal(b)).toBe('w');
    goal(b).name = 'Big day';
    expect(guessWeddingGoal(b)).toBe('w');
    b.savings!.push({ id: 'h', name: 'House', accountId: 'wf', balance: 0, asOf: TODAY });
    expect(guessWeddingGoal(b)).toBeUndefined();
  });
});
