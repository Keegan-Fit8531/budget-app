// All dates are plain ISO calendar dates ("YYYY-MM-DD"), handled in UTC so
// there are no time-zone or daylight-saving surprises.
import { remember } from './remember';

export type ISODate = string;

export function toDate(iso: ISODate): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

const two = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** Written out by hand: `toISOString()` takes three times as long, and one change to the budget asks for thousands. */
export function toISO(d: Date): ISODate {
  const y = d.getUTCFullYear();
  // Any other year, or a date that isn't one, the slow way: it writes the first and refuses the second.
  if (!(y >= 1000 && y <= 9999)) return d.toISOString().slice(0, 10);
  return `${y}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

/** A real `YYYY-MM-DD` day (not "2026-13-45", or a year of five figures). */
export const isDay = (s: unknown): s is ISODate => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(toDate(s)) === s;

/**
 * What's wrong with a date box's date, for the form to say; empty when it's fine (`optional`: it can be left
 * empty). A box can be cleared, and while a year is typed it holds every step of it (0202, 20270): worked with,
 * those put up the error screen or a cost nothing can read. So check before a preview uses it too, not only on Save.
 */
export function dateError(d: string, optional = false): string {
  if (!d) return optional ? '' : 'Pick a date.';
  return isDay(d) && d >= '1900' && d < '2200' ? '' : 'Check the year in the date.';
}

const DAY = 86400000;
/** Days since 1 January 1970. */
const dayNumber = remember((iso) => toDate(iso).getTime() / DAY);

export function addDays(iso: ISODate, n: number): ISODate {
  return toISO(new Date((dayNumber(iso) + n) * DAY));
}

export function diffDays(a: ISODate, b: ISODate): number {
  return dayNumber(b) - dayNumber(a);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(iso: ISODate): number {
  return toDate(iso).getUTCDay();
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Build a date for a day-of-month, clamping (e.g. the 31st in February → 28th/29th). */
export function dateInMonth(year: number, month0: number, day: number): ISODate {
  const y = year + Math.floor(month0 / 12);
  const m = ((month0 % 12) + 12) % 12;
  return toISO(new Date(Date.UTC(y, m, Math.min(day, daysInMonth(y, m)))));
}

/** Same day of month, n months later (clamped to the month's last day). */
export function addMonths(iso: ISODate, n: number): ISODate {
  const d = toDate(iso);
  return dateInMonth(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate());
}

/**
 * Gem Visa's billing cycle ends on the 20th. The next cycle-end on or after `from`
 * (the 20th of this month if `from` is on or before the 20th, otherwise next month's).
 */
export function gemCycleEndOnOrAfter(from: ISODate): ISODate {
  const d = toDate(from);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  return day <= 20 ? dateInMonth(y, m, 20) : dateInMonth(y, m + 1, 20);
}

/**
 * When a Gem plan ends: `months` statement months (21st–20th) after the one `from` is in, not counting
 * that one. Gem's "My plans": moved on 17 Nov, a 6-month plan expires 20 May; "33 of 36 months remaining"
 * in December ends 20 Sep, three years on.
 */
export function gemEndsFromMonthsLeft(from: ISODate, months: number): ISODate {
  return addMonths(gemCycleEndOnOrAfter(from), Math.max(1, Math.round(months)));
}

/** 1st, 2nd, 3rd, 4th … 21st, 22nd … */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
}

export function todayISO(): ISODate {
  const now = new Date();
  return toISO(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function fmtShort(iso: ISODate): string {
  const d = toDate(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "19 Nov", or "19 Nov 2025" when that could be another one: a year that's past, or a day a year or more ahead. */
export function fmtWhen(iso: ISODate, today: ISODate): string {
  const clear = iso < today ? iso.slice(0, 4) === today.slice(0, 4) : iso < addMonths(today, 12);
  return `${fmtShort(iso)}${clear ? '' : ` ${iso.slice(0, 4)}`}`;
}

/** Two dates as a range, with the years when it crosses one: "3 Nov to 15 Nov", "17 Nov 2025 to 15 Nov 2026". */
export function fmtSpan(a: ISODate, b: ISODate): string {
  return a.slice(0, 4) === b.slice(0, 4) ? `${fmtShort(a)} to ${fmtShort(b)}` : `${fmtShort(a)} ${a.slice(0, 4)} to ${fmtShort(b)} ${b.slice(0, 4)}`;
}

export function fmtDay(iso: ISODate): string {
  const d = toDate(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export function monthName(iso: ISODate): string {
  return MONTHS_LONG[toDate(iso).getUTCMonth()];
}
