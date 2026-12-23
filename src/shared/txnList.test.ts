import { describe, expect, it } from 'vitest';
import type { Txn } from '../core/types';
import { lastMonthFlow } from '../features/accounts/logic/moneyFlow';
import { budget } from '../testing/fixtures';
import { fullBudget } from '../testing/fullBudget';
import { monthTitle, openMonths, spentIn, txnGroups, txnName, txnRows, txnSearch } from './txnList';

const t = (date: string, amount: number, description: string, merchant?: string): Txn => ({ date, amount, description, ...(merchant && { merchant }) }) as Txn;
const sum = (list: readonly { amount: number }[]) => list.reduce((n, x) => n + x.amount, 0);
const names = (rows: readonly { name: string }[]) => rows.map((r) => r.name);

const b = budget();
b.accounts = [
  { ...b.accounts[0], id: 'spending', name: 'Spending', number: '12-3456-0654321-00' },
  { ...b.accounts[0], id: 'bills', name: 'Bills', number: '12-3456-0654321-55' },
];
/** Settled: the bank sends them oldest first. */
const items = [
  t('2025-11-30', -1200, 'CORNER BAKERY CARD NUMBER: 4111 **** **** 1234'),
  t('2026-09-02', -7325, 'PAK N SAVE HILLTOP', 'PAK\'nSAVE'),
  t('2026-10-14', -4410, 'Woolworths Hilltop'),
  t('2026-10-14', -950, 'Corner Bakery'),
  t('2026-10-15', 250000, 'Acme Widgets Wages'),
  t('2026-11-03', -3999, 'Paypal *Books'),
];
/** Not settled: the bank sends them latest first. */
const pending = [t('2026-11-04', -1875, 'Harbour Cinema'), t('2026-11-04', -600, 'Corner Bakery'), t('2026-11-03', -2200, 'Mobil Hilltop')];
const rows = txnRows(b, items, pending);

describe('what a list of transactions holds', () => {
  it('is every transaction the bank sent, once each, adding up to the same total', () => {
    const inGroups = txnGroups(rows).flatMap((g) => g.rows);
    expect(inGroups).toHaveLength(items.length + pending.length);
    expect(new Set(inGroups.map((r) => r.txn))).toEqual(new Set([...items, ...pending]));
    expect(sum(inGroups)).toBe(sum(items) + sum(pending));
  });

  it('does so for every account and card of a budget the size of the real one', () => {
    const full = fullBudget();
    const lists = [...full.accounts.map((a) => [full.accountTransactions?.[a.id], full.pendingTransactions?.[a.id]]), ...(full.debts ?? []).map((d) => [d.transactions, d.pending])]
      .map(([settled = [], waiting = []]) => [settled, waiting]).filter(([settled, waiting]) => settled.length + waiting.length);
    expect(lists.length).toBeGreaterThan(2);
    for (const [settled, waiting] of lists) {
      const inGroups = txnGroups(txnRows(full, settled, waiting)).flatMap((g) => g.rows);
      expect(inGroups.map((r) => r.txn).sort((x, y) => (x.date + x.amount).localeCompare(y.date + y.amount))).toEqual([...settled, ...waiting].sort((x, y) => (x.date + x.amount).localeCompare(y.date + y.amount)));
      expect(sum(inGroups)).toBe(sum(settled) + sum(waiting));
    }
  });

  it('puts what’s pending first, then a month each, the latest first all the way down', () => {
    expect(txnGroups(rows).map((g) => [g.key, names(g.rows)])).toEqual([
      ['pending', ['Harbour Cinema', 'Corner Bakery', 'Mobil Hilltop']],
      ['2026-11', ['Paypal *Books']],
      ['2026-10', ['Acme Widgets Wages', 'Corner Bakery', 'Woolworths']],
      ['2026-09', ['Pak’nSave']],
      ['2025-11', ['Corner Bakery']],
    ]);
  });

  it('counts a month’s spending as the card’s Spent tile does: money moved between your accounts isn’t spent', () => {
    const list = [...items, t('2026-10-20', -30000, 'To: 12-3456-0654321-55 Debit Transfer 093012'), t('2026-10-21', 5000, 'From: 12-3456-0654321-55 Credit Transfer 061544')];
    const october = txnGroups(txnRows(b, list)).find((g) => g.key === '2026-10')!;
    expect(names(october.rows.filter((r) => r.moved))).toEqual(['From Bills', 'To Bills']);
    expect(october.spent).toBe(4410 + 950);
    // The tile looks at the 30 days to a day: to 31 October, that's the whole month but the 1st.
    expect(october.spent).toBe(lastMonthFlow({ ...b, accountTransactions: { spending: list } }, 'spending', '2026-10-31').spent);
  });

  it('a card moving a purchase onto a plan, in and out, isn’t spending either', () => {
    expect(spentIn(txnRows(b, [t('2026-10-02', -64900, 'Plan Transfer In'), t('2026-10-02', 64900, 'Plan Transfer Out'), t('2026-10-02', -1500, 'Harbour Cinema')]))).toBe(1500);
  });
});

describe('what a row is called', () => {
  it.each([
    // [the bank's text, the shop it names, what the row says]
    ['U-Go Hilltop Card number: 4111 **** **** 1234', undefined, 'U-Go Hilltop'],
    ['PAK N SAVE HILLTOP', undefined, 'Pak’nSave'],
    ['Acme Energy 8001234567 INV0012345', undefined, 'Acme Energy'],
    ['Surety Co Phoneplan 9876543', 'Phoneplan Insurance', 'Phoneplan Insurance'],
    ['Payment Received - Thank You', undefined, 'Payment Received'],
    ['Design* A1234', undefined, 'Design'],
    ['Paypal *Books', 'PayPal', 'Paypal *Books'],
    ['J Smith Movies Movies', undefined, 'J Smith Movies'],
    ['J Smith Phone Bill Phone Bill', undefined, 'J Smith Phone Bill'],
    // Nothing left once it's tidied: the bank's text is better than an empty row.
    ['Card number: 4111 **** **** 1234', undefined, 'Card number: 4111 **** **** 1234'],
  ])('%s', (description, merchant, name) => {
    expect(txnName({ description, merchant })).toBe(name);
  });
});

describe('searching', () => {
  const search = txnSearch(rows);
  it.each([
    ['', rows.length],
    ['   ', rows.length],
    ['bakery', 3],
    ['pak n save', 1],
    ['paknsave', 1],
    ['bakery oct', 1],
    ['october', 3],
    ['bakery 2025', 1],
    ['groceries', 2],
    ['73', 1],
    ['$73.25', 1],
    ['2,500', 1],
    ['14 oct', 2],
    ['nothing like it', 0],
  ])('“%s” finds %i', (typed, found) => {
    expect(search(typed)).toHaveLength(found);
  });

  it('finds a shop by the category you gave it', () => {
    expect(names(txnSearch(rows, { 'harbour cinema': 'groceries' })('groceries'))).toContain('Harbour Cinema');
  });
});

describe('the months', () => {
  it('open until there are 20 rows to look at, and the rest start folded', () => {
    const month = (key: string, n: number) => ({ key, spent: 0, rows: Array.from({ length: n }, () => rows[0]) });
    expect([...openMonths([month('pending', 30), month('2026-11', 9), month('2026-10', 11), month('2026-09', 40)])]).toEqual(['2026-11', '2026-10']);
    expect([...openMonths([month('2026-11', 160), month('2026-10', 160)])]).toEqual(['2026-11']);
  });

  it('say which year, once it isn’t this one', () => {
    expect([monthTitle('2026-10', '2026-11-04'), monthTitle('2025-11', '2026-11-04')]).toEqual(['October', 'November 2025']);
  });
});
