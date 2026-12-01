import { describe, expect, it } from 'vitest';
import { addDays } from '../../../core/dates';
import { periodContaining } from '../../../engine/periods';
import { cycleSoFar, lastCycle, makeReview, parseReview, reviewDue, reviewForPay, reviewInput, saveReview, KEEP_REVIEWS, type MonthlyReview } from './review';
import { seedBudget } from '../../../core/seed';
import type { Budget } from '../../../core/types';

const words = { headline: 'A steady month.', summary: 'Fine.', good: ['No gambling.'], bad: ['Takeaways.'], tips: ['Cook more.'] };

function withSpending(today: string): Budget {
  const b = structuredClone(seedBudget) as Budget;
  b.settings.budgetStart = undefined;
  const c = lastCycle(b, today);
  const acc = b.accounts[0].id;
  b.accountTransactions = { [acc]: [
    { date: c.start, description: 'POS W/D 1234 PAK N SAV', amount: -8000 },
    { date: addDays(c.start, 3), description: 'MCDONALDS', amount: -1550, merchant: 'McDonald’s' },
    { date: addDays(c.start, 4), description: 'TFR TO SAVINGS', amount: -20000 },
    { date: c.end, description: 'SALARY', amount: 300000 },
    { date: today, description: 'NEW WORLD', amount: -4000 },
  ] };
  b.payActuals = { [c.start]: 400000 };
  return b;
}

describe("this month's insights", () => {
  const today = '2026-11-20';
  it('the last cycle is the pay before today’s, and it’s due once it has transactions', () => {
    const b = withSpending(today);
    const c = lastCycle(b, today);
    expect(c.end < periodContaining(today, b.settings).start).toBe(true);
    expect(addDays(c.end, 1)).toBe(periodContaining(today, b.settings).start);
    expect(reviewDue(b, today)?.start).toBe(c.start);
    expect(reviewDue({ ...b, accountTransactions: {} }, today)).toBeNull();
  });
  it('what’s sent: the cycle’s pay, totals and its purchases (not transfers), nothing after', () => {
    const b = withSpending(today);
    const text = reviewInput(b, lastCycle(b, today));
    expect(text).toContain('Pay (net) this cycle: $4000.00');
    expect(text).toContain('$95.50 over 2 purchases'); // the transfer isn't spending
    expect(text).toMatch(/\|McDonald’s\|15\.50\|Takeaways/);
    expect(text.split('Purchases this cycle')[1]).not.toMatch(/transfer/i);
    expect(text).not.toContain('NEW WORLD'); // today's is in the next cycle
  });
  it('bills paid from the accounts payday fills for them are said apart, so rent isn’t taken for overspending', () => {
    const b = withSpending(today);
    const c = lastCycle(b, today);
    b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: b.groups[0].id });
    b.accountTransactions!.rent = [{ date: addDays(c.start, 1), description: 'CITY PROPERTY MANAGERS RENT', amount: -40000 }];
    const text = reviewInput(b, c);
    expect(text).toContain('$495.50 over 3 purchases');
    expect(text).toContain('Of that, $400.00 was paid from the accounts payday fills for planned costs');
    expect(text).toContain('Day to day (the pay account and cards): $95.50');
  });
  it('the review keeps the app’s own totals, and a saved one isn’t due again; a so-far one is replaced on payday', () => {
    const b = withSpending(today);
    const c = lastCycle(b, today);
    const r = makeReview(b, c, words, '2026-11-20T01:00:00Z');
    expect(r).toMatchObject({ from: c.start, to: c.end, pay: 400000, spent: 9550, count: 2 });
    expect(r.categories.map((x) => x.label)).toEqual(['Groceries', 'Takeaways and fast food']);
    saveReview(b, { ...r, partial: true });
    expect(reviewDue(b, today)?.start).toBe(c.start);
    saveReview(b, r);
    expect(reviewDue(b, today)).toBeNull();
  });
  it('so far this cycle: from payday to today, marked as part way', () => {
    const b = withSpending(today);
    const s = cycleSoFar(b, today);
    expect(s).toMatchObject({ start: periodContaining(today, b.settings).start, end: today, partial: true });
    expect(reviewInput(b, s)).toContain('NEW WORLD');
    expect(makeReview(b, s, words, 'x').partial).toBe(true);
  });
  it('keeps two years and reads only a usable reply', () => {
    const b = structuredClone(seedBudget) as Budget;
    for (let i = 0; i < 30; i++) saveReview(b, { ...makeReview(withSpending(today), lastCycle(b, today), words, 'x'), from: `2024-${String(i).padStart(2, '0')}` });
    expect(Object.keys(b.reviews!)).toHaveLength(KEEP_REVIEWS);
    expect(parseReview('not json')).toBeNull();
    expect(parseReview('{"headline":""}')).toBeNull();
    expect(parseReview(JSON.stringify({ ...words, good: ['a', 7, ''] }))?.good).toEqual(['a']);
  });
});

describe('sorting shops out of Other', () => {
  it('only unknown shops are sent, with no amounts; guesses fill in, your own choices still win', async () => {
    const { otherShops, shopMap, categorizeTxn } = await import('./spending');
    const { sortInput, parseSorted } = await import('../../../services/reader/sortShops');
    const txns = [
      { date: '2026-11-01', description: 'Kiri Talk Mid Card number: 4111', amount: -1281 },
      { date: '2026-11-02', description: 'Kiri Talk Mid Card number: 4111', amount: -1230 },
      { date: '2026-11-02', description: 'Pako Mono Mi', amount: -1056 },
      { date: '2026-11-03', description: 'COUNTDOWN HENDERSON', amount: -4520 },
    ];
    const b: { shopCategories?: Record<string, string>; shopGuesses?: Record<string, string> } = {};
    const shops = otherShops(txns, b);
    expect(shops.map((s) => [s.shop, s.count])).toEqual([['Kiri Talk', 2], ['Pako Mono', 1]]);
    const sent = sortInput(shops);
    expect(sent).not.toMatch(/12\.81|2026/);
    const got = parseSorted(JSON.stringify({ shops: [{ shop: 'Kiri Talk', category: 'eating-out' }, { shop: 'Made up', category: 'shopping' }, { shop: 'Pako Mono', category: 'nonsense' }] }), shops);
    expect(got).toEqual({ 'kiri talk': 'eating-out' });
    b.shopGuesses = { ...got, 'pako mono': 'other' };
    expect(categorizeTxn(txns[0], shopMap(b)).category).toBe('eating-out');
    expect(otherShops(txns, b)).toEqual([]); // nothing asked twice
    b.shopCategories = { 'kiri talk': 'takeaways' };
    expect(categorizeTxn(txns[0], shopMap(b)).category).toBe('takeaways');
  });
});

describe('the review for the pay being looked at', () => {
  const rv = (from: string, to: string) => ({ from, to } as MonthlyReview);
  const reviews = [rv('2026-10-19', '2026-11-18'), rv('2026-11-19', '2026-11-26')];
  it('is the one overlapping the pay', () => {
    expect(reviewForPay(reviews, { start: '2026-10-19', end: '2026-11-18' })?.from).toBe('2026-10-19');
    expect(reviewForPay(reviews, { start: '2026-11-19', end: '2026-12-17' })?.from).toBe('2026-11-19');
  });
  it('is the latest for a pay after them all, and none for an earlier pay without one', () => {
    expect(reviewForPay(reviews, { start: '2026-12-18', end: '2027-01-18' })?.from).toBe('2026-11-19');
    expect(reviewForPay(reviews, { start: '2026-09-19', end: '2026-10-18' })).toBeUndefined();
    expect(reviewForPay([], { start: '2026-12-18', end: '2027-01-18' })).toBeUndefined();
  });
});
