import { describe, expect, it } from 'vitest';
import { debtPay, owed } from '../../features/debts/logic/amounts';
import { settleDue } from '../../features/debts/logic/payments';
import { applyBank } from './bank';
import { cardPaid } from './cardPayments';
import { debtBudget, debt } from '../../testing/fixtures';

describe('card payments seen in a bank account', () => {
  const go = { id: 'a1', name: 'Go', number: '06-0999-0123456-00', type: 'CHECKING', institution: 'ANZ', balance: 500, transactions: true };
  const tx = (id: string, date: string, description: string, amount: number) => ({ account: 'a1', id, date, description, amount, balance: null, merchant: null });
  const links = { a1: 'account:everyday' };
  const waiting = (date: string, amount: number) => ({ account: 'a1', date, description: 'Afterpay', amount, merchant: null });
  /** One sync of `everyday`: what has settled, and what's still pending. What Afterpay owes after it. */
  const sync = (b: ReturnType<typeof debtBudget>, today: string, settled: [string, number][], pending: [string, number][] = []) => {
    applyBank(b, { accounts: [go], transactions: settled.map(([d, a], i) => tx(`t${i}`, d, 'Afterpay', a)), pending: pending.map(([d, a]) => waiting(d, a)) }, links, today);
    return owed(debt(b, 'afterpay'));
  };
  const notes = (b: ReturnType<typeof debtBudget>) => debt(b, 'afterpay').bankPayments!.map((p) => [p.date, p.amount, p.counted]);

  it('knows a transfer to Gem Visa or Q Mastercard from everything else', () => {
    const b = debtBudget();
    const t = (description: string, amount = -5000) => cardPaid(b, { date: '2026-11-16', description, amount })?.id;
    expect(t('Q Mastercard Smith Id1234567890')).toBe('qcard');
    expect(t('BP Q Mastercard Smith ID1234567890')).toBe('qcard');
    expect(t('Gem Visa Smith J 000000123456 000011112222')).toBe('gem');
    expect(t('BP Gem Visa Smith J 000000123456')).toBe('gem');
    expect(t('Gem Visa refund', 5000)).toBeUndefined(); // money in isn't a payment
    expect(t('Gemma’s Cafe')).toBeUndefined();
    expect(t('Countdown Henderson')).toBeUndefined();
    expect(t('Student loan')).toBeUndefined(); // repaid from salary, never from the account
  });

  it('a payment over what was planned comes off what’s owed, once', () => {
    const b = debtBudget();
    const data = { accounts: [go], transactions: [tx('t1', '2026-11-15', 'Q Mastercard Smith Id1234567890', -120)] };
    const r = applyBank(b, data, links, '2026-11-16', '2026-11-16T09:00:00.000Z');
    expect(r[0].cardPayments).toEqual([{ debt: 'Q Mastercard', amount: 12000, date: '2026-11-15', from: 'everyday', counted: 12000 }]);
    expect(owed(debt(b, 'qcard'))).toBe(38000);
    expect(debt(b, 'qcard').bankPayments).toHaveLength(1);
    // The same transfer on the next sync isn't counted again.
    applyBank(b, data, links, '2026-11-17');
    expect(owed(debt(b, 'qcard'))).toBe(38000);
    expect(b.bankSeen?.['account:everyday']).toBeTruthy();
  });

  it('a payment the plan already counts as paid isn’t taken off twice', () => {
    const b = debtBudget();
    const q = debt(b, 'qcard');
    q.paid = [{ date: '2026-11-14', amount: 12000, name: 'Other purchases', synthetic: true }];
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-15', 'BP Q Mastercard Smith', -150)] }, links, '2026-11-16');
    expect(owed(q)).toBe(50000 - 3000); // only the $30 over the planned $120
    expect(q.bankPayments?.[0]).toMatchObject({ amount: 15000, counted: 3000 });
  });

  it('a payment you said is still to send isn’t covered by the extra one that paid it early', () => {
    const b = debtBudget();
    const q = debt(b, 'qcard');
    q.paid = [{ date: '2026-11-14', amount: 12000, name: 'Other purchases', synthetic: true }];
    b.billChecks = { 'unpaid|qcard|2026-11-14': '2026-11-15' };
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-15', 'BP Q Mastercard Smith', -150)] }, links, '2026-11-16');
    expect(owed(q)).toBe(50000 - 15000); // all of it
    expect(q.bankPayments?.[0]).toMatchObject({ amount: 15000, counted: 15000 });
  });

  it('a balance checked after the payment already has it taken off', () => {
    const b = debtBudget();
    debt(b, 'qcard').balance = { amount: 40000, asOf: '2026-11-16' };
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-15', 'Q Mastercard', -120)] }, links, '2026-11-16');
    expect(owed(debt(b, 'qcard'))).toBe(40000);
    expect(debt(b, 'qcard').bankPayments?.[0].counted).toBe(0);
  });

  it('old Afterpay payments in a bank account’s history never clear today’s orders', () => {
    const b = debtBudget();
    const ap = debt(b, 'afterpay');
    const before = owed(ap);
    // A sync that brings in a year of history: Afterpay instalments paid long before these orders.
    const old = Array.from({ length: 30 }, (_, i) => tx(`o${i}`, `2025-${String(6 + Math.floor(i / 5)).padStart(2, '0')}-0${1 + (i % 5)}`, 'Afterpay', -41.69));
    applyBank(b, { accounts: [go], transactions: old }, links, '2026-11-16');
    expect(owed(ap)).toBe(before);
    expect(ap.plans).toHaveLength(2);
    expect(ap.bankPayments?.every((p) => p.counted === 0)).toBe(true);
  });

  it('a card linked to the bank itself: its payments are noted, but what it owes is the card’s own', () => {
    const b = debtBudget();
    const q = debt(b, 'qcard');
    q.balance = { amount: 50000, asOf: '2026-11-10' };
    b.bankLinks = { ...links, c1: 'debt:qcard' };
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-15', 'Q Mastercard Smith Id1234567890', -50)] }, b.bankLinks, '2026-11-16');
    expect(q.bankPayments).toEqual([expect.objectContaining({ date: '2026-11-15', amount: 5000, counted: 0 })]);
    expect(owed(q)).toBe(50000);
  });

  it('a $50 Q Mastercard transfer is not swallowed by a larger nearby planned payment', () => {
    const b = debtBudget();
    const q = debt(b, 'qcard');
    // Payday already planned $200 for Q; an ad-hoc $50 from ANZ is a separate payment.
    q.paid = [{ date: '2026-11-14', amount: 20000, name: 'Other purchases', synthetic: true }];
    q.balance = { amount: 50000, asOf: '2026-11-10' };
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-15', 'Q Mastercard Smith Id1234567890', -50)] }, links, '2026-11-16');
    // Must count the full $50 (a $200 planned nearby must not cover it).
    expect(q.bankPayments?.[0]).toMatchObject({ amount: 5000, counted: 5000 });
    expect((q.bankPayments?.[0].planned ?? []).some((k) => k.includes('|20000|'))).toBe(false);
    expect(owed(q)).toBe(45000);
  });

  it('a pending ANZ transfer to Q Mastercard still reduces what Q owes', () => {
    const b = debtBudget();
    debt(b, 'qcard').balance = { amount: 50000, asOf: '2026-11-10' };
    applyBank(b, {
      accounts: [go],
      transactions: [],
      pending: [{ account: 'a1', date: '2026-11-16', description: 'Q Mastercard Smith Id1234567890', amount: -50, merchant: null }],
    }, links, '2026-11-16');
    expect(debt(b, 'qcard').bankPayments?.[0]).toMatchObject({ amount: 5000, counted: 5000, date: '2026-11-16' });
    expect(owed(debt(b, 'qcard'))).toBe(45000);
  });

  describe('noted while pending, then settled days later under that day’s date', () => {
    it('comes off what’s owed once', () => {
      const b = debtBudget();
      expect(sync(b, '2026-11-13', [], [['2026-11-13', -5]])).toBe(2333 - 500);
      expect(sync(b, '2026-11-17', [['2026-11-16', -5]])).toBe(2333 - 500);
      expect(sync(b, '2026-11-18', [['2026-11-16', -5]])).toBe(2333 - 500);
      expect(notes(b)).toEqual([['2026-11-13', 500, 500]]);
    });

    it('another of the same amount is a second payment, on the day the first settles or the day after it was made', () => {
      for (const day of ['2026-11-16', '2026-11-14']) {
        const b = debtBudget();
        sync(b, '2026-11-13', [], [['2026-11-13', -5]]);
        expect(sync(b, '2026-11-16', [['2026-11-16', -5]], [[day, -5]])).toBe(2333 - 1000);
        expect(sync(b, '2026-11-17', [['2026-11-16', -5], ['2026-11-17', -5]])).toBe(2333 - 1000);
        expect(notes(b)).toHaveLength(2);
      }
    });

    it('6 days later it’s another payment', () => {
      const b = debtBudget();
      sync(b, '2026-11-12', [], [['2026-11-12', -5]]);
      expect(sync(b, '2026-11-18', [['2026-11-18', -5]])).toBeLessThan(2333 - 500);
      expect(notes(b)).toHaveLength(2);
    });
  });

  describe('made the day Afterpay’s orders were read from a screenshot', () => {
    /** Read on 11 Nov, with $23.33 owed and any orders `bought` since 8 Nov (their price, what's left), when `before` was owed. */
    const read = (before: number, ...bought: [number, number][]) => {
      const b = debtBudget(), ap = debt(b, 'afterpay');
      ap.plans.push(...bought.map(([original, remaining], i) => ({
        id: `new-${i}`, name: `New ${i}`, type: 'afterpay' as const, original, remaining, asOf: '2026-11-11', purchaseDate: '2026-11-10', instalments: [{ date: '2026-12-10', amount: remaining }],
      })));
      ap.history = [{ asOf: '2026-11-08', amount: before }, { asOf: '2026-11-11', amount: owed(ap) }];
      return b;
    };

    it('after it: comes off the same day, once, and so does a second one', () => {
      const b = read(2333);
      expect(sync(b, '2026-11-11', [], [['2026-11-11', -11]])).toBe(1233);
      expect(sync(b, '2026-11-11', [], [['2026-11-11', -11], ['2026-11-11', -6]])).toBe(633);
      expect(sync(b, '2026-11-14', [['2026-11-13', -11], ['2026-11-13', -6]])).toBe(633);
      expect(notes(b)).toEqual([['2026-11-11', 1100, 1100], ['2026-11-11', 600, 600]]);
    });

    it('after it: comes off in full, whatever was paid before the screenshot', () => {
      const b = read(2333);
      debt(b, 'afterpay').paid = [{ date: '2026-11-10', amount: 617, name: 'FreshChoice', planId: 'ap-2' }];
      expect(sync(b, '2026-11-11', [], [['2026-11-11', -11]])).toBe(1233);
    });

    it('before it: what’s owed had fallen by it, so it’s in the screenshot, and still is once settled', () => {
      const b = read(2333 + 1100);
      expect(sync(b, '2026-11-11', [], [['2026-11-11', -11]])).toBe(2333);
      expect(sync(b, '2026-11-14', [['2026-11-13', -11]])).toBe(2333);
      expect(notes(b)).toEqual([['2026-11-11', 1100, 0]]);
      // Another that afternoon came after it.
      expect(sync(b, '2026-11-14', [['2026-11-13', -11], ['2026-11-11', -6]])).toBe(1733);
    });

    it('before it, though orders bought since hide the fall, or it was the first payment on one', () => {
      expect(sync(read(2333 + 1100, [4000, 4000]), '2026-11-11', [], [['2026-11-11', -11]])).toBe(2333 + 4000);
      expect(sync(read(2333, [4000, 3000]), '2026-11-11', [], [['2026-11-11', -10]])).toBe(2333 + 3000);
    });

    it('with nothing before it to tell by, or only a card’s balance, it’s taken to be in', () => {
      expect(sync(debtBudget(), '2026-11-11', [], [['2026-11-11', -11]])).toBe(2333);
      const b = debtBudget(), q = debt(b, 'qcard');
      q.balance = { amount: 50000, asOf: '2026-11-11' };
      q.history = [{ asOf: '2026-11-08', amount: 50000 }, { asOf: '2026-11-11', amount: 50000 }];
      applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-11', 'Q Mastercard', -120)] }, links, '2026-11-11');
      expect(owed(q)).toBe(50000);
    });
  });

  it('one bigger than what’s planned around then takes that off too, and it isn’t taken again on its day', () => {
    const later = (b: ReturnType<typeof debtBudget>, id: string) => { const d = debt(b, id); settleDue(d, b.settings, '2026-11-22', debtPay(b, d)); return owed(d); };
    // Afterpay: $17.17 due on the 19th, and $20 paid the day before or on the day.
    for (const day of ['2026-11-18', '2026-11-19']) {
      const b = debtBudget();
      expect(sync(b, day, [], [[day, -20]])).toBe(333);
      expect(later(b, 'afterpay')).toBe(333);
    }
    // Just what's due comes off on its day.
    const b = debtBudget();
    expect(sync(b, '2026-11-19', [], [['2026-11-19', -17.17]])).toBe(2333);
    expect(later(b, 'afterpay')).toBe(616);
    // A card sent $100 each payday (the 19th), and paid $150 that day.
    const c = debtBudget();
    Object.assign(c.split.find((l) => l.accountId === 'qcard')!, { amount: 10000, mode: 'fixed' });
    applyBank(c, { accounts: [go], transactions: [tx('t1', '2026-11-19', 'Q Mastercard', -150)] }, links, '2026-11-19');
    expect(debt(c, 'qcard').bankPayments![0].counted).toBe(5000); // over the plan
    expect([owed(debt(c, 'qcard')), later(c, 'qcard')]).toEqual([35000, 35000]);
  });

  it('an extra payment the day after another takes all of itself off, not less what the first paid', () => {
    const b = debtBudget();
    const ap = debt(b, 'afterpay');
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-13', 'Afterpay', -11)] }, links, '2026-11-13');
    expect(owed(ap)).toBe(1233);
    applyBank(b, { accounts: [go], transactions: [tx('t1', '2026-11-13', 'Afterpay', -11), tx('t2', '2026-11-14', 'Afterpay', -12)] }, links, '2026-11-14');
    expect(owed(ap)).toBe(33);
    expect(ap.bankPayments!.map((p) => p.counted)).toEqual([1100, 1200]);
  });
});
