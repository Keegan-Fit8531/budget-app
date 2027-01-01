import { describe, expect, it } from 'vitest';
import { matchBills, nameMatch, otherMoves } from './billMatch';
import { billTracker } from './balances/billTracker';
import { estimateBalance, unpaidByBalanceDay } from './balances/estimate';
import { depositFor } from './balances/deposits';
import { periodContaining, shiftPeriod } from './periods';
import { billTxns, billsBudget } from '../testing/fixtures';

const { out, toWeekly, fromWeekly } = billTxns;
const bills = billsBudget;

describe('names the bank uses for a bill', () => {
  it('matches typos, cut-off names and known payees', () => {
    expect(nameMatch('Spotfiy', { description: 'Spotify Card number: 4111' })).toBe(2);
    expect(nameMatch('Kindergarten', { description: 'Hillside Kindergardten Sam P' })).toBe(2);
    expect(nameMatch('Canva', { description: 'Paypal *Canv Card number: 4111' })).toBe(2);
    expect(nameMatch('Netflix', { description: 'Paypal *Canv Card number: 4111' })).toBe(0);
    expect(nameMatch('YouTube', { description: 'Google Youtu Card number' })).toBe(2);
    expect(nameMatch('Mobile', { description: 'Spark Pay Mo Card number' })).toBe(1);
    expect(nameMatch('iCloud storage', { description: 'Apple.Com/Bi Card number' })).toBe(1);
    expect(nameMatch('Car insurance', { description: 'Tower Insurance 8208' })).toBe(0);
  });
});

describe('matching bills to the bank', () => {
  it('one payment for two bills on a day (car + contents insurance)', () => {
    const b = bills([{ name: 'Car insurance', amount: 10950, start: '2026-01-22' }, { name: 'Contents insurance', amount: 5225, start: '2026-01-22' }],
      { bills: [out('2026-11-22', 16175, 'Tower Insurance 100200300')] });
    const m = matchBills(b, 'bills', '2026-11-19', '2026-12-18', '2026-11-22');
    expect(m.filter((x) => x.how === 'direct' && x.shared)).toHaveLength(2);
  });

  it('a bill on the Weekly card, made up by a transfer the day before: paid, nothing to move', () => {
    const b = bills([{ name: 'Internet (Skinny)', amount: 7900, start: '2026-01-20' }],
      { bills: [toWeekly('2026-11-19', 7900)], weekly: [out('2026-11-20', 7900, 'Skinny Fixed Card number: 4111')] });
    const t = billTracker(b, 'bills', '2026-11-22');
    const row = t.rows.find((r) => r.name === 'Internet (Skinny)')!;
    expect(row.status).toBe('paid');
    expect(row.match).toMatchObject({ how: 'card', from: 'weekly' });
    expect(row.match?.cover?.date).toBe('2026-11-19');
    expect(t.toMove).toEqual([]);
    expect(t.moves).toEqual([]);
  });

  it('a bill on the Weekly card not made up yet: its money is to move, not spare', () => {
    const b = bills([{ name: 'Netflix', amount: 1800, start: '2026-01-20' }],
      { weekly: [out('2026-11-21', 5397, 'Netflix New Card number: 4111')] }, 30000);
    const t = billTracker(b, 'bills', '2026-11-22');
    expect(t.toMove).toMatchObject([{ to: 'weekly', amount: 1800 }]);
    expect(t.spare).toBe(30000 - 1800);
    // "No need to move it" keeps the money here as spare.
    b.billChecks = { 'move|i0|2026-11-20': '2026-11-22' };
    expect(billTracker(structuredClone(b), 'bills', '2026-11-22').spare).toBe(30000);
  });

  it('money moved across for a bill before its card charge shows: paid', () => {
    const b = bills([{ name: 'Internet (Skinny)', amount: 8300, start: '2026-01-23' }], { bills: [toWeekly('2026-11-22', 8300)] });
    const row = billTracker(b, 'bills', '2026-11-22').rows.find((r) => r.name === 'Internet (Skinny)')!;
    expect(row.status).toBe('paid');
    expect(row.match).toMatchObject({ how: 'moved', from: 'weekly' });
  });

  it("a bill the bank hasn't shown is still to come (its money is still there)", () => {
    const b = bills([{ name: 'Canva', amount: 2000, start: '2026-01-19' }], {});
    const t = billTracker(b, 'bills', '2026-11-22');
    const row = t.rows.find((r) => r.name === 'Canva')!;
    expect(row).toMatchObject({ status: 'due', late: true });
    expect(t.spare).toBe(50000 - 2000);
    // "It's been paid" counts it as paid.
    b.billChecks = { 'paid|i0|2026-11-19': '2026-11-22' };
    expect(billTracker(structuredClone(b), 'bills', '2026-11-22').rows.find((r) => r.name === 'Canva')!.status).toBe('paid');
  });

  describe('two costs one payment could be for (iCloud $19.99, and a one-off Apple order)', () => {
    const apple = (date: string, amount: number) => out(date, amount, 'Apple.Com/Bi Card number: 4111');
    const paidOn = (oneOff: object, txns: ReturnType<typeof apple>[]) =>
      matchBills(bills([{ name: 'iCloud storage', amount: 1999, start: '2026-01-20' }, { name: 'Apple', frequency: 'once', ...oneOff }], { bills: txns }), 'bills', '2026-11-19', '2026-12-18', '2026-11-24')
        .map((m) => [m.outflow.name, m.txn?.date]);

    it('it pays the one it’s to the cent, not the one with the closer name', () => {
      expect(paidOn({ amount: 1949, start: '2026-11-20' }, [apple('2026-11-20', 1999)])).toEqual(expect.arrayContaining([['iCloud storage', '2026-11-20'], ['Apple', undefined]]));
      // The same amount: the one that was due, not a one-off dated after it came out.
      expect(paidOn({ amount: 1999, start: '2026-11-22' }, [apple('2026-11-20', 1999)])).toEqual(expect.arrayContaining([['iCloud storage', '2026-11-20'], ['Apple', undefined]]));
    });

    it('a one-off paid a day or two early is paid; an order only when it’s to the cent, as it was still to come on its date', () => {
      const early = [apple('2026-11-20', 1999), apple('2026-11-21', 5000)];
      expect(paidOn({ amount: 5200, start: '2026-11-22' }, early)).toContainEqual(['Apple', '2026-11-21']);
      expect(paidOn({ amount: 5200, start: '2026-11-22', onOrder: true }, early)).toContainEqual(['Apple', undefined]);
      expect(paidOn({ amount: 5000, start: '2026-11-22', onOrder: true }, early)).toContainEqual(['Apple', '2026-11-21']);
    });
  });

  describe('one payment for several weeks of a cost', () => {
    // $25 every Monday: 23 Nov, 30 Nov, 7 Dec and 14 Dec this pay (19 Nov – 17 Dec).
    const kindy = { name: 'Kindergarten', amount: 2500, frequency: 'weekly' as const, start: '2026-01-05' };
    const paid = (date: string, amount: number) => out(date, amount, 'Hillside Kindergardten Sam P');
    const row = (t: ReturnType<typeof billTracker>, date: string) => t.rows.find((r) => r.date === date)!;

    it('paid ahead: $50 pays this week and next, nothing to come, nothing over', () => {
      const b = bills([kindy], { bills: [paid('2026-11-23', 2500), paid('2026-11-30', 2500), paid('2026-12-08', 5000)] }, 20000, '2026-12-08');
      const t = billTracker(b, 'bills', '2026-12-08');
      for (const d of ['2026-12-07', '2026-12-14']) expect(row(t, d)).toMatchObject({ status: 'paid', match: { how: 'direct', shared: true, dates: 2 } });
      expect(t.toCome).toBe(0);
      expect(t.over).toEqual([]);
      expect(t.spare).toBe(20000);
      // The balance already has 14 Dec out: the end of the pay isn't $25 lower.
      expect(estimateBalance(b, 'bills', '2026-12-17', '2026-12-08')).toBe(20000);
    });

    it("an exact account's next payday doesn't send the week paid ahead again", () => {
      const b = bills([kindy], { bills: [paid('2026-11-23', 2500), paid('2026-11-30', 2500), paid('2026-12-08', 5000)] }, 5000, '2026-12-08');
      b.split[0].mode = 'exact';
      const next = shiftPeriod(periodContaining('2026-12-08', b.settings), 1, b.settings);
      // 18 Dec – 18 Jan has five Mondays ($125); the $50 in the account is all left over.
      expect(depositFor(b, 'bills', next, '2026-12-08')).toBe(12500 - 5000);
    });

    it("a one-off of part of it at the kindy on another card (something bought there) doesn't take the week the $50 paid ahead", () => {
      const b = bills([kindy], { bills: [paid('2026-11-23', 2500), paid('2026-11-30', 2500), paid('2026-12-08', 5000)], weekly: [paid('2026-12-11', 1250)] }, 20000, '2026-12-11');
      const t = billTracker(b, 'bills', '2026-12-11');
      for (const d of ['2026-12-07', '2026-12-14']) expect(row(t, d)).toMatchObject({ status: 'paid', match: { how: 'direct', shared: true, dates: 2 } });
      // Nothing to move to Weekly allowance for it, and the $50 isn't $25 over.
      expect(t.toMove).toEqual([]);
      expect(t.over).toEqual([]);
      expect(t.spare).toBe(20000);
    });

    it('a part payment from its own account is left out the same way: it shows as money out, not as the bill', () => {
      const b = bills([kindy], { bills: [paid('2026-11-23', 2500), paid('2026-11-30', 2500), paid('2026-12-08', 5000), paid('2026-12-11', 1250)] }, 20000, '2026-12-11');
      const t = billTracker(b, 'bills', '2026-12-11');
      expect(row(t, '2026-12-14').match).toMatchObject({ shared: true, dates: 2 });
      expect(t.moves.map((m) => m.txn.amount)).toEqual([-1250]);
    });

    it('a week still unpaid before it is paid first (catching up), then the next', () => {
      const b = bills([kindy], { bills: [paid('2026-11-23', 2500), paid('2026-12-08', 5000)] }, 20000, '2026-12-08');
      const t = billTracker(b, 'bills', '2026-12-08');
      expect(['2026-11-30', '2026-12-07', '2026-12-14'].map((d) => row(t, d).status)).toEqual(['paid', 'paid', 'due']);
      expect(t.toCome).toBe(2500);
    });

    it('a whole month at once, even at five times the amount', () => {
      const b = bills([{ ...kindy, start: '2026-11-23' }], { bills: [paid('2026-11-23', 12500)] }, 20000, '2026-11-23');
      const t = billTracker(b, 'bills', '2026-11-23');
      expect(t.rows.every((r) => r.status === 'paid')).toBe(true);
      expect(t.toCome).toBe(0);
    });
  });

  describe('a one-off charge that comes out days or weeks after its date (an Apple order)', () => {
    // Owed from 12 Dec, this pay (19 Nov – 17 Dec); the next pay starts 18 Dec (the 19th is a Saturday).
    const apple = { name: 'Apple', amount: 2750, frequency: 'once' as const, start: '2026-12-12' };
    const icloud = { name: 'iCloud storage', amount: 500, start: '2026-01-30' };
    const charge = (date: string, amount = 2750) => out(date, amount, 'Apple.Com/Bi Card number: 4111');
    const toCome = (t: ReturnType<typeof billTracker>) => t.rows.filter((r) => r.status !== 'paid').map((r) => [r.name, r.amount]);

    it('still to come after its pay ends, so the next pay keeps its money aside', () => {
      const now = billTracker(bills([apple], {}, 50000, '2026-12-15'), 'bills', '2026-12-15');
      expect(toCome(now)).toEqual([['Apple', 2750]]);
      const b = bills([apple], {}, 50000, '2026-12-22');
      const t = billTracker(b, 'bills', '2026-12-22');
      expect(t.period.start).toBe('2026-12-18');
      expect(t.rows[0]).toMatchObject({ name: 'Apple', status: 'due', late: true });
      expect(t.spare).toBe(50000 - 2750 - t.rows.filter((r) => r.name !== 'Apple' && r.status !== 'paid').reduce((s, r) => s + r.amount, 0));
      expect(unpaidByBalanceDay(b, 'bills', '2026-12-22', '2026-12-22')).toBe(2750);
    });

    it('paid once a charge named for it shows up, weeks later, even near a bill with the same payee (iCloud)', () => {
      const b = bills([apple, icloud], { bills: [charge('2026-12-30', 500), charge('2027-01-05')] }, 50000, '2027-01-06');
      const t = billTracker(b, 'bills', '2027-01-06');
      expect(t.rows.find((r) => r.name === 'Apple')).toBeUndefined();
      expect(unpaidByBalanceDay(b, 'bills', '2027-01-06', '2027-01-06')).toBe(0);
      const prev = matchBills(b, 'bills', '2026-11-19', '2026-12-17', '2027-01-06');
      expect(prev.find((m) => m.outflow.name === 'Apple')?.txn?.date).toBe('2027-01-05');
      expect(t.rows.find((r) => r.name === 'iCloud storage')?.match?.txn?.amount).toBe(-500);
    });

    it("weeks later, a payment of the same amount that isn't named for it doesn't pay it", () => {
      const b = bills([apple], { bills: [out('2027-01-05', 2750, 'Countdown Card number: 4111')] }, 50000, '2027-01-06');
      expect(toCome(billTracker(b, 'bills', '2027-01-06'))).toContainEqual(['Apple', 2750]);
    });

    it("\"It's been paid\" stops carrying it", () => {
      const b = bills([apple], {}, 50000, '2026-12-22');
      b.billChecks = { 'paid|i0|2026-12-12': '2026-12-22' };
      expect(billTracker(b, 'bills', '2026-12-22').rows.find((r) => r.name === 'Apple')).toBeUndefined();
    });
  });

  it('money you moved in yourself is listed, payday is not', () => {
    const b = bills([], { bills: [
      fromWeekly('2026-11-19', 50000),
      { ...fromWeekly('2026-11-19', 15000), description: 'From: 06-0000-0000001-00 Credit Transfer 5678' },
    ] });
    const moves = otherMoves(b, 'bills', '2026-11-19', '2026-12-17', '2026-11-19', 50000, '2026-11-22');
    expect(moves.map((m) => [m.txn.amount, m.other?.id])).toEqual([[15000, 'weekly']]);
  });
});
