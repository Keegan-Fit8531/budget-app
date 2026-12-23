import type { Cents } from './types';

const nzd = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD' });
const nzd0 = new Intl.NumberFormat('en-NZ', { style: 'currency', currency: 'NZD', maximumFractionDigits: 0 });
const twoPlaces = new Intl.NumberFormat('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function money(c: Cents, opts: { whole?: boolean; sign?: boolean } = {}): string {
  const f = opts.whole ? nzd0 : nzd;
  const s = f.format(Math.abs(c) / 100);
  if (c < 0) return `−${s}`;
  return opts.sign && c > 0 ? `+${s}` : s;
}

/** Like money(), but leaves off ".00" on whole-dollar amounts ($520, $19.99), so lists read faster. */
export function cash(c: Cents, opts: { whole?: boolean; sign?: boolean } = {}): string {
  return money(c, { ...opts, whole: opts.whole || c % 100 === 0 });
}

/** $1,234.56, always with its cents: for the reasons and warnings the maths writes, thousands at a time (`toLocaleString` is 40 times slower). */
export const dollars = (c: Cents): string => `$${twoPlaces.format(c / 100)}`;

/** Split into dollars and cents parts for the big-number display. */
export function moneyParts(c: Cents): { main: string; cents: string } {
  const s = money(c);
  const i = s.lastIndexOf('.');
  return i < 0 ? { main: s, cents: '' } : { main: s.slice(0, i), cents: s.slice(i) };
}

/** Parse "1,234.56" or "$80" into cents; null if invalid. Takes the "−" amounts are shown with, so a shown one can be pasted in. */
export function parseMoney(s: string): Cents | null {
  const clean = s.replace(/[$,\s]/g, '').replace(/^\u2212/, '-');
  if (!/^-?\d*(\.\d{0,2})?$/.test(clean) || !/\d/.test(clean)) return null;
  return Math.round(parseFloat(clean) * 100);
}

/** What's wrong with a typed amount (`parseMoney`'s result), for the form to say; empty when it's fine. `zeroOk` for a box where $0 is an answer (what payday sends). */
export function amountError(c: Cents | null, zeroOk = false): string {
  if (c === null) return 'Enter an amount in dollars and cents, like 18.50.';
  if (zeroOk) return c < 0 ? 'Enter $0 or more.' : '';
  return c <= 0 ? 'Enter an amount above $0.' : '';
}

export function centsToInput(c: Cents): string {
  return (c / 100).toFixed(2);
}
