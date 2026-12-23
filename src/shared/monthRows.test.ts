import { describe, expect, it } from 'vitest';
import { monthGroups, monthTitle, openMonths, rowSearch, type MonthRow } from './monthRows';

const names = (rows: readonly { name: string }[]) => rows.map((r) => r.name);
const row = (date: string, amount: number, name: string, more: Partial<MonthRow> = {}): MonthRow => ({ id: `${date}-${name}`, date, amount, name, ...more });
/** Latest first, as every list by month is. */
const rows = [
  row('2026-11-04', -1875, 'Harbour Cinema', { pending: true, words: () => 'Fun' }),
  row('2026-11-04', -600, 'Corner Bakery', { pending: true, words: () => 'Eating out' }),
  row('2026-11-03', -3999, 'Paypal *Books'),
  row('2026-10-15', 250000, 'Acme Widgets Wages'),
  row('2026-10-14', -950, 'Corner Bakery', { words: () => 'Eating out' }),
  row('2026-10-14', -4410, 'Woolworths', { words: () => 'Groceries' }),
  row('2026-09-02', -7325, 'Pak’nSave', { words: () => 'Groceries PAK N SAVE HILLTOP' }),
  row('2025-11-30', -1200, 'Corner Bakery', { words: () => 'Eating out' }),
];

describe('a list by month', () => {
  it('holds every row once, under what’s pending and then a month each, in the order it was given', () => {
    const groups = monthGroups(rows);
    expect(groups.map((g) => [g.key, g.rows.length])).toEqual([['pending', 2], ['2026-11', 1], ['2026-10', 3], ['2026-09', 1], ['2025-11', 1]]);
    expect(groups.flatMap((g) => g.rows)).toEqual(rows);
  });

  it('opens months until there are 20 rows to look at, and the rest start folded', () => {
    const month = (key: string, n: number) => ({ key, rows: Array.from({ length: n }, () => rows[0]) });
    expect([...openMonths([month('pending', 30), month('2026-11', 9), month('2026-10', 11), month('2026-09', 40)])]).toEqual(['2026-11', '2026-10']);
    expect([...openMonths([month('2026-11', 160), month('2026-10', 160)])]).toEqual(['2026-11']);
  });

  it('says which year when a month could be another year’s', () => {
    expect(['2026-10', '2025-11', '2026-11', '2027-01', '2027-10', '2027-11'].map((m) => monthTitle(m, '2026-11-04')))
      .toEqual(['October', 'November 2025', 'November', 'January', 'October', 'November 2027']);
  });
});

describe('searching one', () => {
  const search = rowSearch(rows);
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

  it('gives back the same rows while nothing is typed, so the list knows it isn’t searching', () => {
    expect(search('')).toBe(rows);
    expect(names(search('fun'))).toEqual(['Harbour Cinema']);
  });
});
