import { addDays } from '../../../core/dates';
import type { Txn } from '../../../core/types';
import { EXPORT_CODE } from '../../../features/insights/logic/spending';

// ---------------------------------------------------------------------------------------------
// One payment can reach an account twice: from the bank connection, and from an export or statement you
// upload. They word it differently ("Spark Pay Mo Card number: …", "VT SPARK PAY MO"), and an export dates
// one made in the evening, at a weekend or on a holiday the next working day. Saved twice, it's counted
// twice in Insights and the account's months, so each row is matched to what's there before it's added.
// ---------------------------------------------------------------------------------------------

/**
 * The most days after a payment that a bank account's export dates it: Thursday evening before Easter is Tuesday.
 * A card's goes by the card's own dates, as its connection does.
 */
const lateFor = (type: 'account' | 'debt') => (type === 'account' ? 5 : 0);

const ACCOUNT = /\d{2}-\d{4}-\d{7}-\d{2,3}/;

/** A row's text without its card number, or what an export puts after one. */
const words = (t: Txn) => t.description.replace(/\s*(?:card number:|\d{6}\*+\d{4}).*$/i, '').trim();

/**
 * A row from an export or a statement, not the bank connection: "Details · Type", an account number with no
 * To:/From:, or capitals ("VT SPARK PAY MO", "HARBOUR Insurance"), as the connection gives each word only one
 * ("Harbour Insurance"). A row with "Card number:" is the connection's, whatever its capitals ("ANZ S3A1234 …").
 */
const fromExport = (t: Txn) => !/card number:/i.test(t.description)
  && (t.description.includes(' · ') || t.description.search(ACCOUNT) === 0 || /[A-Z]{2}|[a-z][A-Z]/.test(t.description));

/**
 * The starts a row can be matched by: as written, without "To:"/"From:", and without an export's type code.
 * A statement read again words the rest differently, so only the first 4 letters and digits count.
 */
const starts = (t: Txn) => {
  const text = words(t);
  return [text, text.replace(/^(?:to|from):\s*/i, ''), text.replace(EXPORT_CODE, '')]
    .map((f) => f.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4)).filter(Boolean);
};

const sameStart = (a: Txn, b: Txn) => {
  const other = starts(b);
  return a.description === b.description || starts(a).some((s) => other.includes(s));
};

/** The long numbers in a row's text, the last being the payment's own: a transfer's time, a bill's reference. Not the account it went to. */
const numbers = (t: Txn) => words(t).replace(ACCOUNT, ' ').match(/\d{5,}/g) ?? [];

/** Whether two rows' numbers say it's one payment (an export can cut one short); undefined when either has none. */
function sameNumber(a: Txn, b: Txn): boolean | undefined {
  const x = numbers(a), y = numbers(b);
  if (!x.length || !y.length) return undefined;
  const among = (n: string, all: string[]) => all.some((o) => o.startsWith(n) || n.startsWith(o));
  return among(x[x.length - 1], y) || among(y[y.length - 1], x);
}

/**
 * Which of `rows` are payments in `saved` already, by index, each saved row used up once (a second coffee the same
 * day is a second payment). The same amount and start, on the same day; or up to `late` days apart when one is an
 * export's, dated later than the bank's. Rows whose numbers agree go first, then the nearest day. Rows whose
 * numbers differ are two payments, except on one day when `loose` (a statement read again can misread a digit).
 */
function pairUp(rows: Txn[], saved: Txn[], late: number, loose = false): Map<number, number> {
  const on = new Map<string, number[]>();
  saved.forEach((t, i) => { const k = `${t.date}|${t.amount}`; on.set(k, [...(on.get(k) ?? []), i]); });
  const pairs = new Map<number, number>(), used = new Set<number>();
  const pass = (agree: boolean | undefined, days: number) => rows.forEach((t, i) => {
    if (pairs.has(i)) return;
    const exported = fromExport(t);
    const hit = on.get(`${addDays(t.date, exported ? -days : days)}|${t.amount}`)?.find((j) => !used.has(j)
      && (!days || fromExport(saved[j]) !== exported) && sameStart(t, saved[j]) && sameNumber(t, saved[j]) === agree);
    if (hit !== undefined) { used.add(hit); pairs.set(i, hit); }
  });
  for (const agree of [true, undefined]) for (let days = 0; days <= late; days++) pass(agree, days);
  if (loose) pass(false, 0);
  return pairs;
}

/** The transactions not saved already (an export overlapping one before, or the bank's). */
export function newTransactions(existing: Txn[], incoming: Txn[], type: 'account' | 'debt'): Txn[] {
  const known = pairUp(incoming, existing, lateFor(type), true);
  return incoming.filter((_, i) => !known.has(i));
}

/**
 * A list saved without its copies: an export's row for a payment the bank connection has too (the bank's stays,
 * with the shop's tidy name), and one two exports have, with a type code and without.
 */
export function withoutCopies(list: Txn[], type: 'account' | 'debt'): Txn[] {
  const at = list.map((_, i) => i), gone = new Set<number>();
  const drop = (copies: number[], from: number[], late: number) => {
    for (const i of pairUp(copies.map((x) => list[x]), from.map((x) => list[x]), late).keys()) gone.add(copies[i]);
  };
  const exported = at.filter((i) => fromExport(list[i])), coded = (i: number) => EXPORT_CODE.test(list[i].description);
  drop(exported, at.filter((i) => !fromExport(list[i])), lateFor(type));
  const rest = exported.filter((i) => !gone.has(i));
  drop(rest.filter((i) => !coded(i)), rest.filter(coded), 0);
  return list.filter((_, i) => !gone.has(i));
}
