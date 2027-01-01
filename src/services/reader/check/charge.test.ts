import { describe, expect, it } from 'vitest';
import { billTracker } from '../../../engine/balances/billTracker';
import { parseReply } from '../gemini';
import { preview } from '../apply';
import type { Extraction } from '../types';
import { billTxns, billsBudget, checkDoc, upload } from '../../../testing/fixtures';

// An order still to come out of the bank (Apple's Order Details): a one-off cost on the account the payee last
// came out of, still to come until the bank shows it.

const { out } = billTxns;
const TODAY = '2026-12-10';
const apple = (date: string, amount: number) => out(date, amount, 'Apple.Com/Bi Card number: 4111');
/** Misc bills, where Apple last came out, and an Apple order of three purchases ($15.97). */
const budget = () => billsBudget([], { bills: [apple('2026-11-02', 799)] }, 50000, TODAY);
const order = (items = [['Puzzle Pack', '2.99', '2026-12-04'], ['Photo app', '9.99', '2026-12-06'], ['Puzzle Pack', '2.99', '2026-12-08']], total: string | null = '15.97'): Extraction => ({
  kind: 'charge',
  charge: {
    payee: 'Apple', orderId: 'ABC123XYZ', ...(total ? { total: { amount: total, label: 'Total' } } : {}),
    items: items.map(([description, amount, date]) => ({ description, date, amount: { amount } })),
  },
});
const blocks = (b: ReturnType<typeof budget>, ex: Extraction) => checkDoc(b, ex, TODAY).issues.filter((i) => i.level === 'block').map((i) => i.text).join(' ');

describe('reading documents: an order still to come out (an Apple order)', () => {
  it('Gemini’s answer for an order is taken in', () => {
    const reply = { candidates: [{ content: { parts: [{ text: JSON.stringify({ kind: 'charge', charge: { payee: 'Apple', orderId: null, total: { amount: '15.97', label: 'Total' }, items: [] }, notes: null }) }] } }] };
    expect(parseReply(reply, TODAY)).toMatchObject({ kind: 'charge', charge: { payee: 'Apple', total: { amount: '15.97' } } });
  });

  it('becomes a one-off cost on the account it last came out of, still to come, so that account can spare less', () => {
    const b = budget();
    const before = billTracker(structuredClone(b), 'bills', TODAY).spare;
    const r = upload(b, order(), TODAY);
    expect(r.proposal).toMatchObject({ kind: 'charge', item: { name: 'Apple', amount: 1597, frequency: 'once', start: TODAY, accountId: 'bills', note: 'Order ABC123XYZ' } });
    const t = billTracker(structuredClone(b), 'bills', TODAY);
    expect(t.rows.find((x) => x.name === 'Apple')).toMatchObject({ status: 'today', amount: 1597 });
    expect(t.spare).toBe(before - 1597);
    expect(preview(budget(), r.proposal!, TODAY).lines[0]).toMatch(/Apple: \$15\.97 still to come out of Misc bills/);
  });

  it('read again with more on it, the same cost grows; read again as it was, nothing changes', () => {
    const b = budget();
    upload(b, order(), TODAY);
    const more = order([['Puzzle Pack', '2.99', '2026-12-04'], ['Photo app', '9.99', '2026-12-06'], ['Puzzle Pack', '2.99', '2026-12-08'], ['Gems', '5.99', '2026-12-09']], '21.96');
    const r = upload(b, more, TODAY);
    expect(r.issues.map((i) => i.text).join(' ')).toMatch(/before at \$15\.97: it becomes \$21\.96/);
    expect(b.items.filter((i) => i.name === 'Apple').map((i) => i.amount)).toEqual([2196]);
    expect(blocks(b, more)).toMatch(/Already added/);
  });

  it('not added once the bank shows it came out', () => {
    const b = budget();
    b.accountTransactions!.bills.push(apple('2026-12-09', 1597));
    expect(blocks(b, order())).toMatch(/already come out: Misc bills shows \$15\.97 to Apple on 9 Dec/);
  });

  describe('another Apple payment near its amount (iCloud, $15.99, came out two days ago)', () => {
    const icloud = { name: 'iCloud storage', amount: 1599, start: '2026-01-08' };
    const withICloud = (due = icloud.start) => billsBudget([{ ...icloud, start: due }], { bills: [apple('2026-12-08', 1599)] }, 50000, TODAY);
    /** A Pending list from Purchase History: no order ID, and no dates on it. */
    const pending = (total: string): Extraction => ({ kind: 'charge', charge: { payee: 'Apple', total: { amount: total, label: 'Total' }, items: [{ description: 'Puzzle Pack', amount: { amount: total } }] } });
    const rows = (b: ReturnType<typeof budget>) => Object.fromEntries(billTracker(structuredClone(b), 'bills', TODAY).rows.map((x) => [x.name, x.status]));

    it('isn’t taken for the order, whether its amount is cents away or the same', () => {
      for (const total of ['15.97', '15.99']) {
        const b = withICloud();
        upload(b, pending(total), TODAY);
        expect(rows(b)).toMatchObject({ 'iCloud storage': 'paid', Apple: 'today' });
      }
    });

    it('nor when the order’s last purchase is after iCloud was due', () => {
      expect(blocks(withICloud('2026-01-05'), order([['Puzzle Pack', '15.99', '2026-12-08']], '15.99'))).toBe('');
    });

    it('then the order’s own payment is the one that pays it', () => {
      const b = withICloud();
      upload(b, pending('15.97'), TODAY);
      b.accountTransactions!.bills.push(apple('2026-12-11', 1597));
      const t = billTracker(structuredClone(b), 'bills', '2026-12-11');
      expect(t.rows.filter((x) => x.status === 'paid').map((x) => [x.name, x.match?.txn?.date])).toEqual(expect.arrayContaining([['iCloud storage', '2026-12-08'], ['Apple', '2026-12-11']]));
    });

    it('an Apple payment from before it that’s no cost’s (an order never added) isn’t it either', () => {
      const b = billsBudget([], { bills: [apple('2026-12-08', 1549)] }, 50000, TODAY);
      upload(b, pending('15.97'), TODAY);
      expect(rows(b)).toMatchObject({ Apple: 'today' });
    });

    it('another order of the same amount that came out isn’t it, by its order ID', () => {
      const b = budget();
      upload(b, order(), '2026-12-08');
      b.accountTransactions!.bills.push(apple('2026-12-09', 1597));
      expect(blocks(structuredClone(b), order())).toMatch(/already come out/);
      const next = order();
      next.charge!.orderId = 'NEXT456';
      expect(blocks(structuredClone(b), next)).toBe('');
    });
  });

  it('no total printed: its purchases added up; nowhere it came out before: you choose the account', () => {
    expect(checkDoc(budget(), order(undefined, null), TODAY).proposal).toMatchObject({ item: { amount: 1597 } });
    expect(blocks(billsBudget([], {}, 50000, TODAY), order())).toMatch(/Choose the account/);
  });
});
