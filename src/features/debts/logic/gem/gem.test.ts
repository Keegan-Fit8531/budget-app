import { beforeEach, describe, expect, it, vi } from 'vitest';
import { debt, heldGemBudget } from '../../../../testing/fixtures';
import { gemPlan } from './gem';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-14T12:00:00Z')); });

describe('gemPlan: worked out once until something it reads changes', () => {
  const b = heldGemBudget(), s = b.settings, gem = debt(b, 'gem');
  const fresh = () => gemPlan(structuredClone(gem), s);

  it('gives the same plan again, and another for another amount a pay', () => {
    expect(gemPlan(gem, s)).toBe(gemPlan(gem, s));
    expect(gemPlan(gem, s, 50000).perPay).toBe(50000);
    expect(gemPlan(gem, s).perPay).not.toBe(50000);
  });

  // A payment, a sync or midnight changes a debt in place, and the same debt is asked about again straight after.
  const changes: [string, () => void][] = [
    ['the balance', () => { gem.balance = { amount: 90000, asOf: '2026-11-10' }; }],
    ['what’s left on a plan', () => { gem.plans[0].remaining = 60000; }],
    ['a plan’s length', () => { gem.plans[0].months = 6; }],
    ['another plan', () => { gem.plans.push({ id: 'p2', name: 'Sofa', type: 'equal', original: 60000, remaining: 60000, asOf: '2026-11-10', purchaseDate: '2026-11-08', months: 12 }); }],
    ['the statement day', () => { gem.statementDay = 5; }],
    ['paying on paydays instead', () => { delete gem.statementDay; }],
    ['the payday', () => { s.paydayDay = 3; }],
    ['what a payday on a Saturday does', () => { s.saturday = s.saturday === 'friday' ? 'monday' : 'friday'; }],
    ['what a payday on a Sunday does', () => { s.sunday = s.sunday === 'friday' ? 'monday' : 'friday'; }],
    ['a payday that moved', () => { s.paydayMoves = { '2026-12': '2026-12-01' }; }],
  ];
  it.each(changes)('is worked out again after a change to %s', (_, change) => {
    const before = gemPlan(gem, s);
    change();
    expect(gemPlan(gem, s)).toEqual(fresh());
    expect(gemPlan(gem, s)).not.toEqual(before);
  });

  it('holds the debt’s own plans, so a plan swapped for an equal one is worked out again', () => {
    gemPlan(gem, s);
    gem.plans = structuredClone(gem.plans);
    expect(gemPlan(gem, s).schedules.map((x) => gem.plans.includes(x.plan))).toEqual([true, true]);
  });

  it('with no date on the card it starts today, so not yesterday’s plan the day after', () => {
    delete gem.balance;
    gem.plans = [{ ...gem.plans[0], asOf: '' }];
    const first = gemPlan(gem, s).schedules[0].payments[0].date;
    vi.setSystemTime(new Date('2027-01-20T12:00:00Z'));
    expect(gemPlan(gem, s).schedules[0].payments[0].date > first).toBe(true);
  });
});
