import { describe, expect, it } from 'vitest';
import type { SavingsGoal } from '../../../core/types';
import { budget } from '../../../testing/fixtures';
import { fullBudget } from '../../../testing/fullBudget';
import { contributions, UNASSIGNED, whoPaid } from './contributions';
import { summariseCosts } from './goalcosts';
import { costSum, goalRing, goalStanding, type GoalFigure } from './goalStanding';
import { forecast } from './savings';

// Paydays to come: 19 Nov, 18 Dec, 19 Jan. $100 a pay goes to the goal.
const today = '2026-11-12';
const goal = (more: Partial<SavingsGoal>) => {
  const b = budget();
  b.accounts.push({ id: 'sv', name: 'Savings', kind: 'bank', color: '#000', groupId: 'savings' });
  b.split.push({ accountId: 'sv', amount: 10000, mode: 'fixed' });
  const g: SavingsGoal = { id: 'g', name: 'Goal', accountId: 'sv', balance: 5000, asOf: today, ...more };
  b.savings = [g];
  return { b, g, c: g.costs ? summariseCosts(b, g, today) : undefined };
};
const words = (f: GoalFigure) => [f.label, f.value, f.note].filter(Boolean).join(' ') + (f.tone ? ` (${f.tone})` : '');
const says = (more: Partial<SavingsGoal>, pay: { sends: number; usual: number; counts?: boolean } = { sends: 10000, usual: 10000 }) => {
  const { b, g, c } = goal(more), s = goalStanding(forecast(b, g, today), c, { counts: true, ...pay }, today);
  return [words(s.main), s.under ?? '', ...s.tiles.map(words)];
};
const cake = { id: 'c', name: 'Cake', amount: 60000, category: 'Food' }, by = { targetDate: '2027-01-20' };

describe('what a goal’s card says', () => {
  it('with costs: short or spare by the date, and what each pay needs to make it up', () => {
    // $50 saved and three pays of $100 make $350.
    expect(says({ ...by, costs: [cake] })).toEqual(['Short by 20 Jan $250 (neg)', '', 'Still to pay $600 1 cost', 'This pay $100 needs $183 (neg)', 'Pays left 3 to 20 Jan']);
    expect(says({ ...by, costs: [{ ...cake, amount: 30050 }] })).toEqual(['Spare by 20 Jan $49.50 (pos)', '', 'Still to pay $301 1 cost', 'This pay $100 as usual', 'Pays left 3 to 20 Jan']);
    // Paid by someone: it didn't have to be saved.
    expect(says({ ...by, costs: [{ ...cake, paid: true, paidOutside: true, paidBy: 'Sam' }] })).toEqual(['Spare by 20 Jan $350 (pos)', '', 'Still to pay $0 all paid', 'This pay $100 as usual', 'Pays left 3 to 20 Jan']);
    expect(says({ costs: [cake] })).toEqual(['In 12 pays $1,250', '', 'Still to pay $600 1 cost', 'This pay $100 as usual']);
  });

  it('with a target: whether it gets there', () => {
    expect(says({ ...by, target: 40000 })).toEqual(['Short by 20 Jan $50 (neg)', 'of $400', 'This pay $100 needs $117 (neg)', 'Pays left 3 to 20 Jan', 'By then $350 projected']);
    expect(says({ ...by, target: 35000 })).toEqual(['By 20 Jan On track (pos)', 'of $350', 'This pay $100 as usual', 'Pays left 3 to 20 Jan', 'By then $350 projected']);
    expect(says({ target: 40000 })).toEqual(['Reached about February 2027', 'of $400', 'This pay $100 as usual', 'In 12 pays $1,250 projected']);
    expect(says({ target: 4000 })).toEqual(['Goal Reached (pos)', 'of $40', 'This pay $100 as usual', 'In 12 pays $1,250 projected']);
    // A pay with its own amount, already more than it needs: what it usually gets.
    expect(says({ ...by, target: 40000 }, { sends: 20000, usual: 10000 })[2]).toBe('This pay $200 usually $100');
    // One that's short this time says what it needs there, and what it usually gets above.
    expect(says({ ...by, target: 40000 }, { sends: 0, usual: 10000 }).slice(1, 3)).toEqual(['of $400 · usually $100 a pay', 'This pay $0 needs $117 (neg)']);
  });

  it('asks nothing of a pay after its date, or already in its balance', () => {
    expect(says({ ...by, costs: [cake] }, { sends: 0, usual: 10000, counts: false }).slice(0, 4)).toEqual(['Short by 20 Jan $250 (neg)', '', 'Still to pay $600 1 cost', 'This pay $0 usually $100']);
  });

  it('with neither: only what goes in, and nothing at all about an empty one', () => {
    expect(says({})).toEqual(['This pay $100', 'About $1,250 in 12 pays']);
    expect(says({}, { sends: 0, usual: 10000 })[0]).toBe('This pay, usually $100 $0');
    const { b, g } = goal({ balance: 0 });
    b.split = b.split.filter((l) => l.accountId !== 'sv');
    expect(goalStanding(forecast(b, g, today), undefined, { sends: 0, usual: 0, counts: true }, today)).toMatchObject({ main: { label: 'This pay', value: '$0' }, under: undefined, tiles: [] });
  });

  it('gives the year only when the date could be another one', () => {
    expect(says({ targetDate: '2028-02-20', target: 9000000 })[0]).toMatch(/^Short by 20 Feb 2028 /);
  });
});

describe('the ring beside it', () => {
  const ring = (more: Partial<SavingsGoal>) => { const { b, g, c } = goal(more); return goalRing(b, g, c, '#123456', today); };
  const shares = (r: ReturnType<typeof goalRing>) => r.slices.map((x) => `${x.label} ${x.value / 100}`);
  const whole = (r: ReturnType<typeof goalRing>) => r.slices.reduce((t, x) => t + x.value, 0);

  it('is as full as what’s saved or paid, out of what it’s for', () => {
    const target = ring({ target: 40000 });
    expect([target.big, target.small, ...shares(target)]).toEqual(['13%', 'saved', 'Saved 50', 'To go 350']);
    const costs = ring({ costs: [cake] });
    expect([costs.big, costs.small, ...shares(costs)]).toEqual(['8%', 'saved', 'Saved 50', 'To go 550']);
    // Over what it's for: full, and no more than that.
    expect([ring({ target: 4000 }).big, ...shares(ring({ target: 4000 }))]).toEqual(['100%', 'Saved 50']);
  });

  it('stays as full when a bill is paid from the fund: that isn’t a step back', () => {
    const before = ring({ balance: 50000, costs: [cake] }), after = ring({ balance: 20000, costs: [cake, { ...cake, id: 'd', amount: 30000, paid: true, paidOn: today }].map((c, i) => (i ? c : { ...c, amount: 30000 })) });
    expect([before.big, after.big, after.small]).toEqual(['83%', '83%', 'covered']);
    expect(shares(after)).toEqual(['Saved 200', 'Paid 300', 'To go 100']);
  });

  it('is each person’s share of what they’ve put in or paid, on a budget with everything in it', () => {
    const b = fullBudget(), g = b.savings![0], on = '2026-12-24', c = summariseCosts(b, g, on), r = goalRing(b, g, c, '#123456', on);
    const put = contributions(b, g, on).filter((p) => p.person !== UNASSIGNED);
    expect(r.slices.filter((x) => x.person).map((x) => x.value)).toEqual(put.map((p) => p.total + p.direct));
    expect(whole(r)).toBe(g.target);
    expect(r.big).toBe(`${Math.round(((g.balance + c.paid) / g.target!) * 100)}%`);
    // No two people the same colour.
    expect(new Set(r.slices.filter((x) => x.person).map((x) => x.color)).size).toBe(put.length);
  });

  it('with nothing to fill: all that’s saved, by who gave it if that’s more than one, and empty with nothing in it', () => {
    expect(ring({})).toEqual({ slices: [{ label: 'Saved', value: 5000, color: '#123456' }], small: 'no target' });
    expect(ring({ balance: 0 })).toEqual({ slices: [], small: 'no target' });
    const gifts = ['Sam', 'Ana'].map((person, i) => ({ id: person, person, amount: 2000 + i * 1000, date: today, received: true }));
    const two = ring({ gifts });
    expect([two.big, two.small, ...shares(two)]).toEqual(['2', 'people', 'Sam 20', 'Ana 30']);
  });
});

describe('the sum behind it', () => {
  const adds = (lines: { amount: number }[]) => lines.slice(0, -1).reduce((t, x) => t + x.amount, 0);
  it('adds up to what it’s short by, with others’ money in it', () => {
    const { g, c } = goal({ ...by, otherPerPay: 2000, gifts: [{ id: 'x', date: '2026-12-01', amount: 3000, received: false }], costs: [cake] });
    const lines = costSum(g, c!, today);
    expect(lines).toEqual([{ label: 'Saved', amount: 5000 }, { label: '3 pays, the last on 19 Jan', amount: 30000 }, { label: 'Others, $20 a pay', amount: 6000 },
      { label: 'Expected from others', amount: 3000 }, { label: 'Still to pay', amount: -60000 }, { label: 'Short by 20 Jan', amount: -16000 }]);
    expect(adds(lines)).toBe(-16000);
  });
  it('adds up on a budget with everything in it', () => {
    const b = fullBudget(), g = b.savings![0], on = '2026-12-24', lines = costSum(g, summariseCosts(b, g, on), on);
    expect(lines[lines.length - 1].label).toBe('Spare by 20 Nov');
    expect(adds(lines)).toBe(lines[lines.length - 1].amount);
  });
  it('is left out when there’s no date to work it out to', () => {
    const { g, c } = goal({ costs: [cake] });
    expect(costSum(g, c!, today)).toEqual([]);
  });
});

describe('who’s put in what', () => {
  it('has everyone, with the same totals as before it was split in two', () => {
    const b = fullBudget(), g = b.savings![0];
    g.people = [...g.people!, 'Ana', 'Lee'];
    g.costs!.push({ id: 'cx', name: 'Shoes', amount: 5000, category: 'Attire', paid: true, paidOutside: true, paidBy: 'Lee' });
    const all = contributions(b, g, '2026-12-24').filter((p) => p.person !== UNASSIGNED), { fund, costs } = whoPaid(b, g, '2026-12-24');
    const sum = (l: { total: number }[]) => l.reduce((t, p) => t + p.total, 0), direct = (l: { direct: number }[]) => l.reduce((t, p) => t + p.direct, 0);
    expect(fund.map((p) => p.person)).toEqual(['Me', 'Sam', 'Ana']); // Ana has nothing yet, and can still be opened
    expect(costs.map((p) => p.person)).toEqual(['Me', 'Sam', 'Lee']); // Lee only paid for a cost
    expect(sum(fund)).toBe(sum(all));
    expect(direct(costs)).toBe(direct(all));
  });
});
