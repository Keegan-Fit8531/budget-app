import { addMonths, fmtDay, monthName, type ISODate } from '../core/dates';
import type { Cents } from '../core/types';

// ---------------------------------------------------------------------------------------------
// A long list by month (MonthList.tsx): its rows under their headings, which months start open, and what a search finds.
// ---------------------------------------------------------------------------------------------

/** One row of a list by month, latest first. */
export interface MonthRow {
  id: string;
  date: ISODate;
  amount: Cents;
  name: string;
  /** Not settled yet: under its own heading, at the top. */
  pending?: boolean;
  /** What else a search finds it by. Worked out on the first letter typed. */
  words?: () => string;
}

export interface MonthGroup<R> { key: string; rows: R[] }

/** The rows under their headings, in order: `pending`, then a month each (`2026-10`). */
export function monthGroups<R extends MonthRow>(rows: readonly R[]): MonthGroup<R>[] {
  const groups = new Map<string, R[]>([['pending', []]]);
  for (const r of rows) {
    const key = r.pending ? 'pending' : r.date.slice(0, 7), group = groups.get(key);
    if (group) group.push(r); else groups.set(key, [r]);
  }
  return [...groups].filter(([, g]) => g.length).map(([key, g]) => ({ key, rows: g }));
}

/** "October", or "October 2025" when that could be another one: a year that's past, or a month a year or more ahead. */
export function monthTitle(key: string, today: ISODate): string {
  const year = key.slice(0, 4), clear = key < today ? year === today.slice(0, 4) : key < addMonths(today, 12).slice(0, 7);
  return `${monthName(`${key}-01`)}${clear ? '' : ` ${year}`}`;
}

/** The months that start open: the latest, and the ones before it until there are 20 rows to look at. */
export function openMonths(groups: readonly MonthGroup<unknown>[]): Set<string> {
  const out = new Set<string>();
  let n = 0;
  for (const g of groups) if (g.key !== 'pending' && n < 20) { out.add(g.key); n += g.rows.length; }
  return out;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * A search over the rows. Every word typed has to be in a row's name, its other words or its month ("spark oct"),
 * however it's spaced or punctuated ("pak n save" finds PAK'nSAVE). A number is an amount as it's typed ("73" finds
 * $73.25), a day of the month or a year.
 */
export function rowSearch<R extends MonthRow>(rows: readonly R[]): (typed: string) => readonly R[] {
  let texts: string[] | undefined; // worked out once, on the first letter
  return (typed) => {
    const words = typed.split(/\s+/).filter((w) => plain(w));
    if (!words.length) return rows;
    texts ??= rows.map((r) => plain([r.name, r.words?.() ?? '', fmtDay(r.date), monthName(r.date)].join(' ')));
    const wants = words.map((w) => (/^[−+-]?\$?[\d,]+(\.\d*)?$/.test(w) ? { number: w.replace(/[^\d.]/g, '') } : { text: plain(w) }));
    return rows.filter((r, i) => wants.every(({ number, text }) => (number === undefined ? texts![i].includes(text)
      : (Math.abs(r.amount) / 100).toFixed(2).startsWith(number) || number === String(Number(r.date.slice(8))) || number === r.date.slice(0, 4))));
  };
}
