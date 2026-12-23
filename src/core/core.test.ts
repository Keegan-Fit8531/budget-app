import { describe, expect, it } from 'vitest';
import { dateError, isDay } from './dates';
import { amountError, money, parseMoney } from './money';
import type { Budget } from './types';
import { looksLikeBudget } from './valid';
import { moveAmong } from './order';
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
