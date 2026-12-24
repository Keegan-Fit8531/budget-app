import { describe, expect, it } from 'vitest';
import { addDays, dateError, diffDays, fmtWhen, isDay, toDate, toISO } from './dates';
import { amountError, dollars, money, parseMoney } from './money';
import type { Budget } from './types';
import { looksLikeBudget } from './valid';
import { byDay, dayMark, moveAmong } from './order';
import { budget } from '../testing/fixtures';

describe('checking what comes in', () => {
  it('a lone "." or "-" is not an amount', () => {
    for (const bad of ['', '.', '-', '-.', 'abc', '1.234', '1..2']) expect(parseMoney(bad), bad).toBeNull();
    expect(parseMoney('.5')).toBe(50);
    expect(parseMoney('$1,234.56')).toBe(123456);
    expect(parseMoney('-20')).toBe(-2000);
    expect(parseMoney(money(-12050))).toBe(-12050); // an amount as shown ("−$120.50"), pasted back in
  });

  it('a typed amount that can’t be used says why, and $0 is fine only where it’s an answer', () => {
    expect(amountError(parseMoney('abc'))).toMatch(/dollars and cents/);
    expect(amountError(parseMoney('0'))).toMatch(/above \$0/);
    expect(amountError(parseMoney('0'), true)).toBe('');
    expect(amountError(parseMoney('-5'), true)).toMatch(/\$0 or more/);
    expect(amountError(parseMoney('12.50'))).toBe('');
  });

  it('a date box that can’t be used says why: cleared, half typed (year 0202) or with too long a year', () => {
    expect(dateError('2026-11-03')).toBe('');
    expect(dateError('')).toBe('Pick a date.');
    expect(dateError('', true)).toBe('');
    for (const bad of ['0002-06-10', '0202-06-10', '9999-12-31', '20270-01-01', '2026-02-30']) {
      expect(dateError(bad), bad).toMatch(/^Check the year/);
      expect(dateError(bad, true), bad).toMatch(/^Check the year/);
    }
  });

  it('a day gets its year only when it could be another one', () => {
    const on = (d: string) => fmtWhen(d, '2026-12-24');
    expect(['2026-02-24', '2026-12-24', '2027-02-20', '2027-12-23'].map(on)).toEqual(['24 Feb', '24 Dec', '20 Feb', '23 Dec']);
    expect(['2025-08-11', '2025-12-30', '2027-12-24', '2028-02-20'].map(on)).toEqual(['11 Aug 2025', '30 Dec 2025', '24 Dec 2027', '20 Feb 2028']);
  });

  it('isDay is a real day only', () => {
    expect(['2026-02-28', '2028-02-29'].every(isDay)).toBe(true);
    expect(['2026-02-29', '2026-13-01', 'soon', null, 20261101].some(isDay)).toBe(false);
  });

  it('a backup or the synced file has to have the shape of a budget', () => {
    expect(looksLikeBudget(budget())).toBe(true);
    expect(looksLikeBudget(JSON.parse(JSON.stringify(budget())))).toBe(true);
    const cut = budget() as Partial<Budget>;
    delete cut.split;
    for (const bad of [null, 'budget', [], { version: 1, accounts: [] }, { ...budget(), version: 2 }, cut, { ...budget(), items: [null] }]) expect(looksLikeBudget(bad)).toBe(false);
  });
});

describe('dates and amounts, written out by hand for speed', () => {
  it('toISO writes every day as toISOString does, and refuses a date that isn’t one', () => {
    for (let t = Date.UTC(1899, 11, 25); t < Date.UTC(2101, 0, 5); t += 86400000) {
      const d = new Date(t);
      if (toISO(d) !== d.toISOString().slice(0, 10)) throw new Error(`${d.toISOString()} was written ${toISO(d)}`);
    }
    for (const y of [-1, 0, 202, 999, 1000, 9999, 10000, 27000]) {
      const d = new Date(0);
      d.setUTCFullYear(y, 1, 28);
      expect(toISO(d), `year ${y}`).toBe(d.toISOString().slice(0, 10));
    }
    expect(() => toISO(toDate(''))).toThrow(RangeError);
  });

  it('counts days over a leap year, New Year and daylight saving', () => {
    expect([addDays('2028-02-28', 1), addDays('2027-02-28', 1), addDays('2026-12-31', 1), addDays('2027-01-01', -1)])
      .toEqual(['2028-02-29', '2027-03-01', '2027-01-01', '2026-12-31']);
    expect([diffDays('2028-02-28', '2028-03-01'), diffDays('2026-09-26', '2026-09-28'), diffDays('2027-04-05', '2027-04-03')]).toEqual([2, 2, -2]);
  });

  it('dollars always has its cents, with commas', () => {
    expect([dollars(0), dollars(5), dollars(120000), dollars(123456789), dollars(-250)]).toEqual(['$0.00', '$0.05', '$1,200.00', '$1,234,567.89', '$-2.50']);
  });
});

describe('a list by day', () => {
  const rows = [['2026-11-04', 'a'], ['2026-11-04', 'b'], ['2026-11-19', 'c'], ['2026-12-19', 'd']].map(([date, id]) => ({ date, id }));
  it('has a heading for each day and every row once, in the order given', () => {
    expect(byDay(rows).map(([day, r]) => [day, r.map((x) => x.id).join('')])).toEqual([['2026-11-04', 'ab'], ['2026-11-19', 'c'], ['2026-12-19', 'd']]);
  });
  it('shows each date once: a row on the same date as the one above has no day beside it', () => {
    expect(rows.map((_, i) => dayMark(rows, i))).toEqual(['4', '', '19', '19']);
  });
});

describe('moving things up and down', () => {
  const list = () => ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  it('swaps with the next one shown, skipping ones that aren’t', () => {
    const l = list();
    expect(moveAmong(l, ['a', 'c', 'd'], 'c', -1)).toBe(true);
    expect(l.map((x) => x.id)).toEqual(['c', 'b', 'a', 'd']);
  });
  it('does nothing at either end', () => {
    const l = list();
    expect(moveAmong(l, ['a', 'b'], 'a', -1)).toBe(false);
    expect(moveAmong(l, ['a', 'b'], 'b', 1)).toBe(false);
    expect(l.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});
