import { describe, expect, it } from 'vitest';
import { cardOwed } from './cardOwed';

const tv = { date: '2026-11-10', description: 'TV SHOP', amount: -120000 };
const paid = (amount: number) => ({ date: '2026-11-12', description: 'PAYMENT RECEIVED - THANK YOU', amount });

describe('what a linked card owes (cardOwed)', () => {
  it('adds purchases still pending, as the bank’s balance leaves them out', () => {
    expect(cardOwed(50000, [tv], [])).toBe(170000);
    expect(cardOwed(50000, [tv], [], { owed: 50000, pending: [] })).toBe(170000);
  });
  it('a pending purchase that reaches the balance while still listed pending counts once, on every later sync', () => {
    const before = { owed: 170000, pending: [tv] };
    // The balance rose by exactly the TV, no new lines: it's in the balance now.
    expect(cardOwed(170000, [tv], [], before)).toBe(170000);
    // Next sync, nothing changed: still once.
    expect(cardOwed(170000, [tv], [], { owed: 170000, pending: [tv] })).toBe(170000);
    // Its line arrives (named differently) while it's still listed pending: still once.
    expect(cardOwed(170000, [tv], [{ ...tv, description: 'IN STORE PURCHASE' }], before)).toBe(170000);
    // It leaves the pending list: the balance alone.
    expect(cardOwed(170000, [], [{ ...tv, description: 'IN STORE PURCHASE' }], before)).toBe(170000);
  });
  it('a figure already doubled at the last sync is repaired from the day before’s', () => {
    const lastSync = { owed: 290000, pending: [tv] };
    expect(cardOwed(170000, [tv], [], lastSync)).toBe(290000);
    expect(cardOwed(170000, [tv], [], lastSync, { owed: 170000, pending: [tv] })).toBe(170000);
  });
  it('a rise the new lines explain (a purchase, a fee) is owed on top', () => {
    const before = { owed: 170000, pending: [tv] };
    const shoes = { date: '2026-11-12', description: 'SHOES', amount: -30000 };
    expect(cardOwed(80000, [tv], [shoes], before)).toBe(200000);
    expect(cardOwed(40000, [tv], [paid(10000)], before)).toBe(160000);
    // A newly pending purchase of the same amount is new, not the old one again.
    expect(cardOwed(50000, [tv, { ...tv, date: '2026-11-12' }], [], before)).toBe(290000);
  });
});
