import { describe, expect, it } from 'vitest';
import { matchBills, nameMatch, otherMoves } from './billMatch';
import { billTracker } from './balances/billTracker';
import { estimateBalance } from './balances/estimate';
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
    const b = bills([{ name: 'Internet (Skinny)', amount: 8300, start: '2026-01-20' }],
      { bills: [toWeekly('2026-11-19', 8300)], weekly: [out('2026-11-20', 8300, 'Skinny Fixed Card number: 4111')] });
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

  it('money you moved in yourself is listed, payday is not', () => {
    const b = bills([], { bills: [
      fromWeekly('2026-11-19', 50000),
      { ...fromWeekly('2026-11-19', 15000), description: 'From: 06-0000-0000001-00 Credit Transfer 5678' },
    ] });
    const moves = otherMoves(b, 'bills', '2026-11-19', '2026-12-17', '2026-11-19', 50000, '2026-11-22');
    expect(moves.map((m) => [m.txn.amount, m.other?.id])).toEqual([[15000, 'weekly']]);
  });
});
