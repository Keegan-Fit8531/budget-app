import { describe, expect, it } from 'vitest';
import { txnsIn } from './envelopeMatch';
import { budget } from '../testing/fixtures';

const line = (date: string, description: string, amount = -1000) => ({ date, description, amount });
const said = (b: ReturnType<typeof budget>, from: string, to: string) => txnsIn(b, 'bills', from, to).map((t) => `${t.date.slice(5)} ${t.description}`);

describe('txnsIn: an account’s bank lines between two dates', () => {
  const b = budget();
  b.accountTransactions = { bills: [line('2026-11-03', 'Pear Market'), line('2026-11-20', 'Kiwi Cafe'), line('2026-11-20', 'Apple Shop'), line('2026-11-12', 'Fig Garage')] };
  b.pendingTransactions = { bills: [line('2026-11-21', 'Plum Books'), line('2026-11-20', 'Kiwi Cafe')] };

  it('has both ends, newest first then by name, with a pending line that has since posted once', () => {
    expect(said(b, '0000-01-01', '9999-12-31')).toEqual(['11-21 Plum Books', '11-20 Apple Shop', '11-20 Kiwi Cafe', '11-12 Fig Garage', '11-03 Pear Market']);
    expect(said(b, '2026-11-12', '2026-11-20')).toEqual(['11-20 Apple Shop', '11-20 Kiwi Cafe', '11-12 Fig Garage']);
    expect(said(b, '2026-11-13', '2026-11-19')).toEqual([]);
    expect(txnsIn(b, 'nobody', '0000-01-01', '9999-12-31')).toEqual([]);
  });

  it('gives a list of the caller’s own: turning it round doesn’t turn the next one round', () => {
    txnsIn(b, 'bills', '0000-01-01', '9999-12-31').reverse();
    expect(said(b, '2026-11-20', '9999-12-31')).toEqual(['11-21 Plum Books', '11-20 Apple Shop', '11-20 Kiwi Cafe']);
  });

  it('sees new lines at once, as a sync puts them in: a new list on the same budget', () => {
    b.accountTransactions!.bills = [...b.accountTransactions!.bills, line('2026-11-22', 'Nut Bar')];
    expect(said(b, '2026-11-21', '9999-12-31')).toEqual(['11-22 Nut Bar', '11-21 Plum Books']);
    b.pendingTransactions = { bills: [] };
    expect(said(b, '2026-11-21', '9999-12-31')).toEqual(['11-22 Nut Bar']);
  });
});
