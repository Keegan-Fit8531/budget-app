import { describe, expect, it, vi } from 'vitest';
import { budget, debtBudget, debt } from '../testing/fixtures';
import { tidy } from './upgrade';

describe('tidy (loading an older save)', () => {
  it('turns monthEnvelope (+ envelopeSpan) into envelope', () => {
    const b = budget();
    b.items.push(
      { id: 'gas', name: 'Car gas', amount: 25000, frequency: 'monthly', start: '2026-11-01', accountId: 'x', monthEnvelope: true },
      { id: 'food', name: 'Food shop', amount: 20000, frequency: 'weekly', start: '2026-11-05', accountId: 'x', monthEnvelope: true, envelopeSpan: 'week' },
      { id: 'rent', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-11-05', accountId: 'x' },
    );
    tidy(b);
    expect(b.items.map((i) => i.envelope)).toEqual(['month', 'week', undefined]);
    expect(b.items.some((i) => 'monthEnvelope' in i || 'envelopeSpan' in i)).toBe(false);
  });

  it('turns a Build up account into a Level amount in $10 steps, keeping a rounding of its own', () => {
    const b = budget();
    b.accounts.push(
      { id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' },
      { id: 'car', name: 'Car', kind: 'bank', color: '#000', groupId: 'needs', round: 100 },
    );
    b.split.push(
      { accountId: 'rent', amount: 0, mode: 'build' as never },
      { accountId: 'car', amount: 0, mode: 'build' as never },
    );
    tidy(b);
    expect(b.split.slice(-2).map((l) => l.mode)).toEqual(['smooth', 'smooth']);
    expect(b.accounts.slice(-2).map((a) => a.round)).toEqual([1000, 100]);
  });

  it('gives Scooter gas its $40 limit once, and leaves your later change alone', () => {
    const b = budget();
    b.items.push({ id: 's', name: 'Scooter gas', amount: 5000, frequency: 'monthly', start: '2026-11-01', accountId: 'x', envelope: 'month' });
    tidy(b);
    expect(b.items[0].envelopeUnder).toBe(4000);
    delete b.items[0].envelopeUnder;
    tidy(b);
    expect(b.items[0].envelopeUnder).toBeUndefined();
  });

  it('moves the automatic $50 limit to $40, but not one you set or removed yourself', () => {
    const scooter = (under?: number) => ({ id: 's', name: 'Scooter gas', amount: 5000, frequency: 'monthly' as const, start: '2026-11-01', accountId: 'x', envelope: 'month' as const, envelopeUnder: under });
    const b = budget();
    b.flags = ['scooter-gas-under-50'];
    b.items = [scooter(5000)];
    tidy(b);
    expect(b.items[0].envelopeUnder).toBe(4000);
    for (const under of [3000, undefined]) {
      const c = budget();
      c.flags = ['scooter-gas-under-50'];
      c.items = [scooter(under)];
      tidy(c);
      expect(c.items[0].envelopeUnder).toBe(under);
    }
  });

  it('once, brings plans down to a newer balance that’s lower than they add up to', () => {
    const b = debtBudget();
    debt(b, 'gem').balance = { amount: 150000, asOf: '2026-11-16' };
    tidy(b);
    expect(debt(b, 'gem').plans.reduce((t, p) => t + p.remaining, 0)).toBe(150000);
  });

  it('once, moves a card\'s early payment saved under later paydays to the day it was paid (not Gem\'s)', () => {
    vi.setSystemTime(new Date('2026-11-24T00:00:00Z'));
    const b = debtBudget();
    const q = debt(b, 'qcard'), gem = debt(b, 'gem');
    q.bankPayments = [{ date: '2026-11-20', amount: 30000, from: 'weekly', counted: 30000 }];
    q.paid = [{ date: '2026-11-19', amount: 5000, name: 'A' }, { date: '2026-12-18', amount: 5000, name: 'B' }, { date: '2027-01-19', amount: 4000, name: 'C' }];
    gem.paid = [{ date: '2026-12-21', amount: 5000, name: 'TV' }];
    tidy(b);
    expect(q.paid.map((x) => [x.name, x.date])).toEqual([['A', '2026-11-19'], ['B', '2026-11-20'], ['C', '2026-11-20']]);
    expect(gem.paid[0].date).toBe('2026-12-21');
    q.paid.push({ date: '2027-02-19', amount: 1000, name: 'D' });
    tidy(b);
    expect(q.paid[3].date).toBe('2027-02-19');
    vi.useRealTimers();
  });
});

describe('tidy: an Afterpay order’s total', () => {
  it('once, works it out from "3 of 4" when it was saved under what’s left', () => {
    const b = debtBudget();
    debt(b, 'afterpay').plans = [{ id: 'o', name: 'Shop', type: 'afterpay', original: 5000, remaining: 10000, asOf: '2026-12-01', purchaseDate: '2026-11-27',
      instalments: [{ date: '2026-12-31', amount: 5000, label: '3 of 4' }, { date: '2027-01-14', amount: 5000, label: '4 of 4' }] }];
    tidy(b);
    expect(debt(b, 'afterpay').plans[0].original).toBe(20000);
  });
});

describe('tidy: an export’s copies of bank rows (saved before the duplicate check knew their wording)', () => {
  it('drops each export row the bank also has, and the card payment noted twice for it, once', () => {
    const b = debtBudget();
    debt(b, 'gem').bankPayments = [
      { date: '2026-02-11', amount: 7500, from: 'x', counted: 0 }, { date: '2026-02-11', amount: 7500, from: 'x', counted: 0 },
      { date: '2025-06-01', amount: 5000, from: 'x', counted: 0 }, // its transaction was trimmed long ago: stays
    ];
    b.accountTransactions = { x: [
      { date: '2026-02-11', amount: -7500, description: 'BP Gem Visa J Smith 000000123456 0000111' },
      { date: '2026-02-11', amount: -7500, description: 'Gem Visa J Smith 000000123456 000011112222' },
      { date: '2026-02-12', amount: -1675, description: 'VT AFTERPAY' },
      { date: '2026-02-12', amount: -1675, description: 'Afterpay Card number: 4111 **** **** 1234', merchant: 'Afterpay' },
      { date: '2026-02-13', amount: -999, description: 'VT ONLY IN THE EXPORT' },
    ] };
    b.flags = (b.flags ?? []).filter((f) => f !== 'export-twins');
    tidy(b);
    expect(b.accountTransactions.x.map((t) => t.description)).toEqual(['Gem Visa J Smith 000000123456 000011112222', 'Afterpay Card number: 4111 **** **** 1234', 'VT ONLY IN THE EXPORT']);
    expect(debt(b, 'gem').bankPayments).toHaveLength(2);
    const again = structuredClone(b);
    tidy(again);
    expect(again).toEqual(b);
  });
});

it('tidy: accounts at one bank get endings that tell them apart (with the suffix), once', () => {
  const b = budget();
  b.accounts = [
    { id: 'a', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs', number: '12-3456-0654321-53', ending: '4321' },
    { id: 'c', name: 'Food', kind: 'bank', color: '#000', groupId: 'needs', number: '12-3456-0654321-55', ending: '4321' },
    { id: 'd', name: 'Old upload', kind: 'bank', color: '#000', groupId: 'needs', ending: '9876' },
  ];
  b.flags = (b.flags ?? []).filter((f) => f !== 'endings-with-suffix');
  tidy(b);
  expect(b.accounts.map((a) => a.ending)).toEqual(['4321-53', '4321-55', '9876']);
});
