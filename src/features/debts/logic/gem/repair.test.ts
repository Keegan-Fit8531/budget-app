import { describe, expect, it } from 'vitest';
import { debtBudget, debt } from '../../../../testing/fixtures';
import { repairGemPlans } from './repair';

describe('Gem plans repaired once: end dates a month short, a deal made twice', () => {
  const today = '2026-12-06';
  const setUp = () => {
    const b = debtBudget();
    const g = debt(b, 'gem');
    g.plans = [
      // A 36-month deal: from the purchase, the short count ended it in August, Gem says September.
      { id: 'ring', name: 'Ring shop', type: 'equal', months: 36, original: 200000, remaining: 180000, asOf: today, purchaseDate: '2026-09-11', ends: '2029-08-20', seen: { remaining: 180000, original: 200000, asOf: today } },
      // A 60-month deal set up while pending, then answered again in Plan check when it posted 12 days later.
      { id: 'tv', name: 'TV shop', type: 'equal', months: 60, original: 100000, remaining: 100000, asOf: today, purchaseDate: '2026-11-19', ends: '2031-11-20', seen: { remaining: 100000, original: 100000, asOf: '2026-12-02' } },
      { id: 'ask-2026-12-01-100000', name: 'In Store Purchase', type: 'equal', months: 60, original: 100000, remaining: 54000, asOf: today, purchaseDate: '2026-12-01', ends: '2031-11-20' },
    ];
    g.planAnswers = { '2026-12-01|100000': { months: 60, was: null, on: today } };
    // The twin took the $540 the month's 6-month plan had left, so it was dropped as paid off.
    g.transactions = [
      { date: '2026-11-21', description: 'SUIT SHOP', amount: -54000 },
      { date: '2026-11-22', description: 'PLAN TRANSFER OUT', amount: 54000 }, { date: '2026-11-22', description: 'PLAN TRANSFER IN', amount: -54000 },
      { date: '2026-12-01', description: 'IN STORE PURCHASE', amount: -100000 },
    ];
    g.cardPlans = ['2027-05-20'];
    g.balance = { amount: 334000, asOf: today };
    return g;
  };

  it('ends a statement month later, drops the twin and its answer, and makes the month’s plan again', () => {
    const g = setUp();
    repairGemPlans(g, today);
    expect(g.plans.map((p) => [p.id, p.remaining, p.ends])).toEqual([
      ['ring', 180000, '2029-09-20'],
      ['tv', 100000, '2031-12-20'],
      ['card-2027-06-20', 54000, '2027-06-20'],
    ]);
    expect(g.planAnswers).toEqual({});
  });
});
