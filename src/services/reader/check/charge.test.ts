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

  it('no total printed: its purchases added up; nowhere it came out before: you choose the account', () => {
    expect(checkDoc(budget(), order(undefined, null), TODAY).proposal).toMatchObject({ item: { amount: 1597 } });
    expect(blocks(billsBudget([], {}, 50000, TODAY), order())).toMatch(/Choose the account/);
  });
});
