import { describe, expect, it, vi } from 'vitest';
import { owed } from '../features/debts/logic/amounts';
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

  it('makes a payslip’s employer KiwiSaver what’s left after its tax once, whichever figure was saved', () => {
    const b = budget();
    // Made up: $366.80 before tax, $246.02 after it, $120.78 the tax itself. And a payslip without one.
    const slip = (payDay: string, employerKiwisaver?: number) => ({ payDay, net: 640000, taxableGross: 1048000, kiwisaver: 36680, ...(employerKiwisaver ? { employerKiwisaver } : {}) });
    b.payslips = Object.fromEntries([slip('2026-08-19', 36680), slip('2026-09-18', 24602), slip('2026-10-19', 12078), slip('2026-11-19')].map((s) => [s.payDay, s]));
    const saved = () => Object.values(b.payslips!).map((s) => s.employerKiwisaver);
    tidy(b);
    expect(saved()).toEqual([24602, 24602, 24602, undefined]);
    expect('employerKiwisaver' in b.payslips['2026-11-19']).toBe(false);
    // Only once: a payslip saved after this is after tax already, whatever its cents look like.
    b.payslips['2026-10-19'].employerKiwisaver = 52400;
    tidy(b);
    expect(saved()).toEqual([24602, 24602, 52400, undefined]);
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

describe('tidy: what was saved twice before the bank’s rows, exports and settled payments were matched', () => {
  const row = (date: string, amount: number, description: string) => ({ date, amount, description });
  const paid = (date: string, amount: number, counted: number, planned?: string[]) => ({ date, amount, from: 'x', counted, ...(planned ? { planned } : {}) });
  const load = (b: ReturnType<typeof debtBudget>) => {
    b.flags = (b.flags ?? []).filter((f) => f !== 'copies-dropped');
    tidy(b);
    expect(b.flags).toContain('copies-dropped'); // once
    expect(tidy(structuredClone(b))).toEqual(b);
    return b;
  };

  it('drops each export row the bank also has, and the card payment noted for it', () => {
    const b = debtBudget();
    debt(b, 'gem').bankPayments = [paid('2026-02-12', 7300, 0), paid('2026-02-12', 7300, 0), paid('2026-02-20', 6100, 0), paid('2026-02-23', 6100, 0)];
    b.accountTransactions = { x: [
      row('2026-02-12', -7300, 'BP Gem Visa J Smith 000000123456 0000111'),
      row('2026-02-12', -7300, 'Gem Visa J Smith 000000123456 000011112222'),
      row('2026-02-12', -1675, 'VT AFTERPAY'),
      row('2026-02-12', -1675, 'Afterpay Card number: 4111 **** **** 1234'),
      row('2026-02-13', -999, 'VT ONLY IN THE EXPORT'),
      row('2026-02-20', -6100, 'Gem Visa J Smith 000000123456 000011113333'),
      row('2026-02-23', -6100, 'BP Gem Visa J Smith 000000123456 0000111'),
    ] };
    load(b);
    expect(b.accountTransactions.x.map((t) => t.description)).toEqual(['Gem Visa J Smith 000000123456 000011112222', 'Afterpay Card number: 4111 **** **** 1234', 'VT ONLY IN THE EXPORT', 'Gem Visa J Smith 000000123456 000011113333']);
    expect(debt(b, 'gem').bankPayments).toEqual([paid('2026-02-12', 7300, 0), paid('2026-02-20', 6100, 0)]);
  });

  it('a card’s own list: an export’s copy goes when it’s the same day only', () => {
    const b = debtBudget(), bank = row('2026-02-11', -1200, 'Bay Ferry'), next = row('2026-02-12', -1200, 'BAY FERRY AUCKLAND');
    debt(b, 'qcard').transactions = [bank, { ...next, date: '2026-02-11' }, next];
    expect(debt(load(b), 'qcard').transactions).toEqual([bank, next]);
  });

  it('a payment noted while pending and again once settled is one, on the day it was made, with nothing owed changed', () => {
    const b = debtBudget(), ap = debt(b, 'afterpay'), before = owed(ap);
    b.accountTransactions = { x: [row('2026-11-01', -600, 'Afterpay'), row('2026-11-16', -4140, 'Afterpay'), row('2026-11-23', -900, 'Afterpay'), row('2026-11-24', -900, 'Afterpay'), row('2026-11-26', -800, 'Afterpay')] };
    b.pendingTransactions = { x: [row('2026-11-25', -800, 'Afterpay')] };
    ap.bankPayments = [paid('2026-10-30', 600, 0), paid('2026-11-01', 600, 0), paid('2026-11-13', 4140, 0, ['a']), paid('2026-11-16', 4140, 3000, ['b']), paid('2026-11-23', 900, 900), paid('2026-11-24', 900, 900), paid('2026-11-25', 800, 800), paid('2026-11-26', 800, 800)];
    load(b);
    // Two payments of $9 a day apart have a row each, so both stay; so does one still pending, and one from before the
    // account's first transaction (its own was trimmed).
    expect(ap.bankPayments).toEqual([paid('2026-10-30', 600, 0), paid('2026-11-01', 600, 0), paid('2026-11-13', 4140, 3000, ['a', 'b']), paid('2026-11-23', 900, 900), paid('2026-11-24', 900, 900), paid('2026-11-25', 800, 800), paid('2026-11-26', 800, 800)]);
    expect(owed(ap)).toBe(before);
  });

  it('money moved to a savings fund is noted once, whatever else was paid that day', () => {
    const b = debtBudget(), move = (date: string, amount: number, counted = 0) => ({ date, amount, from: 'x', counted });
    b.accounts.push({ id: 'kernel', name: 'Wedding · Kernel', kind: 'external', color: '#000', groupId: 'savings' });
    b.accountTransactions = { x: [
      row('2026-02-13', -10000, 'Kernel - Adminis Cus Smith J'), row('2026-02-13', -10000, 'Q Mastercard Smith Id1234567890'),
      row('2026-02-13', -10000, 'BP Kernel - Adminis CUS SMITH J'), row('2026-02-13', -10000, 'BP Q Mastercard Smith ID1234567890'),
      row('2026-02-20', -4000, 'Kernel - Adminis Cus Smith J'), row('2026-02-23', -4000, 'BP Kernel - Adminis CUS SMITH J'),
      row('2026-03-02', -5000, 'Kernel - Adminis Cus Smith J'), row('2026-03-03', -5000, 'BP Kernel - Adminis CUS SMITH J'),
    ] };
    debt(b, 'qcard').bankPayments = [paid('2026-02-13', 10000, 0), paid('2026-02-13', 10000, 0)];
    b.savings = [{ id: 'wedding', name: 'Wedding', accountId: 'kernel', balance: 100000, asOf: '2026-03-01', bankMoves: [
      move('2025-12-01', 7000), move('2026-02-13', 10000), move('2026-02-13', 10000), move('2026-02-20', 4000), move('2026-02-23', 4000),
      move('2026-03-02', 5000, 5000), move('2026-03-02', 5000), move('2026-03-03', 5000, 5000),
    ] }];
    load(b);
    expect(b.accountTransactions.x).toHaveLength(4);
    // One from before the account's history stays, and so does any that was added to the fund's balance.
    expect(b.savings[0].bankMoves).toEqual([move('2025-12-01', 7000), move('2026-02-13', 10000), move('2026-02-20', 4000), move('2026-03-02', 5000, 5000), move('2026-03-03', 5000, 5000)]);
    expect(b.savings[0].balance).toBe(100000);
    expect(debt(b, 'qcard').bankPayments).toEqual([paid('2026-02-13', 10000, 0)]);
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
