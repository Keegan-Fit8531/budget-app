import { describe, expect, it } from 'vitest';
import { debtBudget, debt } from '../../../../testing/fixtures';
import { unplanned } from '../amounts';
import { syncCardPlans } from './cardPlans';
import { answerPlan, planAnswers, planQuestions, undoPlanAnswer } from './planCheck';

describe('Plan check: big Gem purchases the bank can’t say the plan of', () => {
  const today = '2026-11-23';
  /** Gem with g1 ($1,200 left) and g2 ($900), owing `owed`. */
  const setUp = (owed: number) => {
    const b = debtBudget();
    const g = debt(b, 'gem');
    g.balance = { amount: owed, asOf: today };
    g.transactions = [
      // Moved onto a 6-month plan: never asked about.
      { date: '2026-11-10', description: 'TAILOR SHOP AUCKLAND NZ', amount: -30000 },
      { date: '2026-11-13', description: 'PLAN TRANSFER OUT', amount: 30000 }, { date: '2026-11-13', description: 'PLAN TRANSFER IN', amount: -30000 },
      // Moved together in one transfer: never asked about.
      { date: '2026-05-06', description: 'SCOOTER SHOP', amount: -90000 },
      { date: '2026-05-07', description: 'HELMET SHOP', amount: -40000 },
      { date: '2026-05-09', description: 'PLAN TRANSFER IN', amount: -130000 },
      // No transfer: a special deal, or an older 6-month plan.
      { date: '2026-07-26', description: 'IN STORE PURCHASE', amount: -30000 },
      { date: '2026-07-06', description: 'BIKE SHOP', amount: -50000 },
      // Before the card's first plan transfer (the bank didn't show them yet): its month's 6-month plan, never asked about.
      { date: '2026-03-02', description: 'TYRE SHOP', amount: -40000 },
      // Too small, and too recent for Gem to have moved it yet.
      { date: '2026-11-12', description: 'CAFE', amount: -2000 },
      { date: '2026-11-21', description: 'SHOE SHOP', amount: -26000 },
    ];
    g.pending = [{ date: '2026-11-19', description: 'TV SHOP', amount: -100000 }];
    return { b, g };
  };

  it('asks about a $250+ purchase posted with no plan transfer, not one still pending (it’s on its month’s 6-month plan)', () => {
    const { b } = setUp(310000);
    expect(planQuestions(b, today).map((q) => [q.name, q.amount])).toEqual([
      ['In Store Purchase', 30000],
      ['Bike Shop', 50000],
    ]);
  });

  it('an answer only asks the length: what’s left comes from the balance, so an older plan can come out paid off', () => {
    // Owed $2,375: g1 and g2 ($2,100) and $275 more. In Gem's order a month's instalment ($25) comes off
    // the 12-month plan first, then the 6-month plan that ends soonest.
    const { b, g } = setUp(237500);
    g.pending = [];
    const [old, bike] = planQuestions(b, today);
    answerPlan(b, old, 12, today);
    answerPlan(b, bike, 6, today);
    expect(g.plans.find((p) => p.purchaseDate === '2026-07-26')).toMatchObject({ name: 'In Store Purchase', type: 'equal', months: 12, original: 30000, remaining: 27500, ends: '2027-08-20' });
    // The 6-month one ends first, so the balance has it paid off; plans set another way keep their amounts.
    expect(g.plans.some((p) => p.purchaseDate === '2026-07-06')).toBe(false);
    expect(g.plans.find((p) => p.id === 'g1')?.remaining).toBe(120000);
    expect(planQuestions(b, today)).toEqual([]);
    expect(planAnswers(b).map((a) => a.title)).toEqual(expect.arrayContaining([
      expect.stringMatching(/^\$300(\.00)? on 26 Jul 2026: 12 months, \$275(\.00)? left$/),
      expect.stringMatching(/^\$500(\.00)? on 6 Jul 2026: 6 months, paid off$/),
    ]));
  });

  it('a plan already here for it is corrected, and Undo puts it back and asks again', () => {
    const { b, g } = setUp(310000);
    // A 6-month plan set up wrongly from a screenshot for the bike, a 12-month deal.
    g.plans.push({ id: 'bk', name: 'Bike shop', type: 'interest-free', months: 6, original: 50000, remaining: 30000, asOf: '2026-11-20', purchaseDate: '2026-07-06', ends: '2027-01-20' });
    const bike = planQuestions(b, today).find((q) => q.amount === 50000)!;
    expect(bike.plan?.id).toBe('bk');
    answerPlan(b, bike, 12, today);
    // Only its length changes: what's left on it stays.
    expect(g.plans.find((p) => p.id === 'bk')).toMatchObject({ type: 'equal', months: 12, remaining: 30000 });
    undoPlanAnswer(b, 'gem', bike.key, today);
    expect(g.plans.find((p) => p.id === 'bk')).toMatchObject({ type: 'interest-free', months: 6 });
    expect(planQuestions(b, today).map((q) => q.key)).toContain(bike.key);
  });

  it('a purchase posted with no transfer is on its month’s 6-month plan until answered: a deal takes it off at once, Undo puts it back', () => {
    // Owed: g1, g2, the tailor's plan and the desk; the older bike and in-store purchases aren't on a plan.
    const { b, g } = setUp(360000);
    g.pending = [];
    g.transactions = [...g.transactions!.filter((t) => t.description !== 'SHOE SHOP'), { date: '2026-11-13', description: 'DESK SHOP', amount: -40000 }];
    const month = () => g.plans.filter((p) => p.id === 'card-2027-06-20').map((p) => p.original);
    syncCardPlans(g, today);
    expect(month()).toEqual([40000]);
    const desk = planQuestions(b, today).find((q) => q.amount === 40000)!;
    answerPlan(b, desk, 12, today);
    // Only the deal holds it (the month's plan isn't changed into it), so nothing is counted twice.
    expect(month()).toEqual([]);
    expect(g.plans.filter((p) => p.original === 40000).map((p) => [p.type, p.months])).toEqual([['equal', 12]]);
    expect(unplanned(g)).toBe(80000);
    undoPlanAnswer(b, 'gem', desk.key, today);
    expect(month()).toEqual([40000]);
    expect(g.plans.filter((p) => p.original === 40000)).toHaveLength(1);
  });

  it('a deal set up while pending isn’t asked about again when it posts later under another name', () => {
    const { b, g } = setUp(410000);
    g.plans.push({ id: 'tv', name: 'TV shop', type: 'equal', months: 60, original: 100000, remaining: 100000, asOf: '2026-11-20', purchaseDate: '2026-11-19', ends: '2031-12-20' });
    // 12 days later the pending TV posts as a plain in-store purchase.
    g.pending = [];
    g.transactions!.push({ date: '2026-12-01', description: 'IN STORE PURCHASE', amount: -100000 });
    expect(planQuestions(b, '2026-12-06').map((q) => q.amount)).not.toContain(100000);
  });

  it('“No plan” takes off a plan here for it; a special deal already set up isn’t asked about', () => {
    const { b, g } = setUp(310000);
    g.plans.push({ id: 'old', name: 'Old', type: 'interest-free', months: 6, original: 30000, remaining: 30000, asOf: '2026-11-20', purchaseDate: '2026-07-26', ends: '2027-01-20' });
    const old = planQuestions(b, today).find((q) => q.amount === 30000)!;
    answerPlan(b, old, 0, today);
    expect(g.plans.some((p) => p.id === 'old')).toBe(false);
    // The TV posts with no plan transfer: asked about, unless it's already set up as a 60-month deal.
    g.pending = [];
    g.transactions!.push({ date: '2026-11-19', description: 'TV SHOP', amount: -100000 });
    expect(planQuestions(b, today).map((q) => q.name)).toEqual(['TV Shop', 'Bike Shop']);
    g.plans.push({ id: 'tv', name: 'TV shop', type: 'equal', months: 60, original: 100000, remaining: 100000, asOf: '2026-11-20', purchaseDate: '2026-11-19', ends: '2031-11-20' });
    expect(planQuestions(b, today).map((q) => q.name)).toEqual(['Bike Shop']);
  });
});
