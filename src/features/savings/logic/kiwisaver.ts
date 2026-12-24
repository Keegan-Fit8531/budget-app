import { nextColor } from '../../../core/colors';
import { addDays, diffDays, weekday, type ISODate } from '../../../core/dates';
import { periodContaining, shiftPeriod } from '../../../engine/periods';
import type { Payslip } from '../../../services/reader/payslip';
import type { Budget, Cents, KiwiReading, KiwiStatement, SavingsGoal } from '../../../core/types';

// ---------------------------------------------------------------------------------------------
// KiwiSaver: a savings goal you don't fund from payday. You and your employer pay in from your
// salary, the government adds its yearly contribution, and nothing is added or taken out by hand.
// What's worth tracking is how the funds do: each balance is kept with the date, and the returns
// between two balances are the change less what went in (from a statement when one says, otherwise
// worked out from your payslips).
// ---------------------------------------------------------------------------------------------

/** A KiwiSaver goal: marked as one, or (unmarked) called KiwiSaver. */
export const isKiwiSaver = (g: Pick<SavingsGoal, 'name' | 'kiwisaver'>): boolean => g.kiwisaver ?? /kiwi\s?saver/i.test(g.name);

/**
 * Employer superannuation contribution tax: taken from your employer's contribution before it reaches the fund. Each
 * rate is for up to so many dollars a year, your salary plus that contribution before the tax (from 1 April 2025).
 */
const ESCT: [upTo: number, rate: number][] = [[18_720, 0.105], [64_200, 0.175], [93_720, 0.3], [216_000, 0.33], [Infinity, 0.39]];
export const esctRate = (yearly: Cents): number => (ESCT.find(([upTo]) => yearly / 100 <= upTo) ?? ESCT[4])[1];
/** The tax on one contribution: on its whole dollars, cut to the cent (Inland Revenue's payroll rules). */
const esct = (before: Cents, rate: number): Cents => Math.floor(Math.floor(before / 100) * rate * 100 + 1e-6);

/** The least an employer puts in, as a share of pay before the tax: 3% (to March 2026, or if you chose 3%), 3.5%, and 4% from April 2028. */
const LEAST = [0.03, 0.035, 0.04];

/**
 * What your employer put in after its tax, which is what reaches the fund. A payslip can print that, the contribution
 * before tax, and the tax itself, and any of the three may be what was read. The cents tell which: all three are worked
 * out for an employer who matches yours, and for one who pays the least, at the rate for your pay and then the others
 * (it goes by last year's pay). Pay is monthly.
 */
export function employerIn(slip: Pick<Payslip, 'kiwisaver' | 'employerKiwisaver' | 'taxableGross' | 'net'>): Cents {
  const read = slip.employerKiwisaver ?? 0, pay = slip.taxableGross ?? slip.net;
  const rate = esctRate((pay + read) * 12);
  const could = [slip.kiwisaver ?? 0, ...LEAST.map((share) => Math.round(pay * share))];
  const is = (c: Cents) => Math.abs(read - c) <= 1;
  if (!could.some(is)) {
    for (const r of [rate, ...ESCT.map((x) => x[1])]) for (const before of could) {
      const tax = esct(before, r);
      if (is(before - tax)) return read;
      if (is(tax)) return before - read;
    }
    // Too little to be before tax.
    if (read < pay * LEAST[0]) return read;
  }
  return read - esct(read, rate);
}

/** What a payslip puts into KiwiSaver: yours, plus your employer's (saved after its tax, see `employerIn`). */
export function slipContribution(slip: Pick<Payslip, 'kiwisaver' | 'employerKiwisaver'>): { you: Cents; employer: Cents; total: Cents } {
  const you = slip.kiwisaver ?? 0, employer = slip.employerKiwisaver ?? 0;
  return { you, employer, total: you + employer };
}

/** The soonest a payday's contributions can be in the fund: the next working day. A balance on payday doesn't have them yet. */
const inFund = (payday: ISODate): ISODate => addDays(payday, [1, 1, 1, 1, 1, 3, 2][weekday(payday)]);

/** The payslip for a pay (by its start), or the nearest one there is. */
function slipNear(b: Pick<Budget, 'payslips'>, start: ISODate): Payslip | undefined {
  const slips = Object.entries(b.payslips ?? {}).filter(([, s]) => s.kiwisaver || s.employerKiwisaver);
  if (!slips.length) return undefined;
  return slips.reduce((best, x) => (Math.abs(diffDays(x[0], start)) < Math.abs(diffDays(best[0], start)) ? x : best))[1];
}

/** What a statement says went in (less withdrawals), or undefined if it doesn't say. */
export function statementIn(s: KiwiStatement): Cents | undefined {
  const parts = [s.employee, s.employer, s.government, s.voluntary];
  if (parts.every((x) => x === undefined)) return undefined;
  return parts.reduce<number>((t, x) => t + (x ?? 0), 0) - (s.withdrawals ?? 0);
}

/** What a statement says the funds earned after tax, or undefined if it doesn't say. */
export function statementEarned(s: KiwiStatement): Cents | undefined {
  if (s.earnings !== undefined) return s.earnings - (s.tax ?? 0);
  return s.returns;
}

/**
 * What went in between two days (after `from`, up to and including `to`). A statement covering the
 * whole stretch gives its average per day; otherwise each payday counts what its payslip (or the
 * nearest payslip) put in, on the day it can be in the fund. `known` is false when neither says.
 */
export function contributedBetween(b: Pick<Budget, 'settings' | 'payslips'>, goal: SavingsGoal, from: ISODate, to: ISODate): { amount: Cents; known: boolean } {
  for (const r of goal.readings ?? []) {
    const s = r.statement;
    const put = s && statementIn(s);
    if (s && put !== undefined && s.since <= from && r.date >= to && r.date > s.since) {
      return { amount: Math.round((put * diffDays(from, to)) / diffDays(s.since, r.date)), known: true };
    }
  }
  if (!Object.values(b.payslips ?? {}).some((s) => s.kiwisaver || s.employerKiwisaver)) return { amount: 0, known: false };
  let total = 0;
  let p = periodContaining(from, b.settings);
  for (let n = 0; inFund(p.start) <= to && n < 1200; n++, p = shiftPeriod(p, 1, b.settings)) {
    const slip = inFund(p.start) > from ? slipNear(b, p.start) : undefined;
    if (slip) total += slipContribution(slip).total;
  }
  return { amount: total, known: true };
}

/** Add a balance (one a day: a later one that day replaces it, keeping fund values it doesn't give). The newest is the goal's balance. */
export function recordReading(goal: SavingsGoal, r: KiwiReading): void {
  // The balance a goal had before its history was kept (from the bank connection, or typed in) is its first reading.
  if (!goal.readings?.length && goal.balance > 0) goal.readings = [{ date: goal.asOf, balance: goal.balance }];
  const list = (goal.readings = goal.readings ?? []);
  const i = list.findIndex((x) => x.date === r.date);
  if (i >= 0) {
    const was = list[i];
    list[i] = { ...was, ...r, ...(r.funds ? {} : was.funds ? { funds: was.funds } : {}), ...(r.statement ? {} : was.statement ? { statement: was.statement } : {}) };
  } else list.push(r);
  list.sort((x, y) => x.date.localeCompare(y.date));
  for (const name of Object.keys(r.funds ?? {})) {
    if (goal.funds?.some((f) => f.name === name)) continue;
    goal.funds = [...(goal.funds ?? []), { name, color: nextColor((goal.funds ?? []).map((f) => f.color)) }];
  }
  if (r.date >= goal.asOf || list.length === 1) { goal.balance = r.balance; goal.asOf = r.date; }
}

export interface KiwiPoint {
  date: ISODate;
  balance: Cents;
  /** Each fund's value (in the goal's fund order); `estimated` when shared out from another day's split. */
  funds: { name: string; color: string; value: Cents }[];
  fundsEstimated: boolean;
  /** Returns since the first balance. */
  returns: Cents;
  /** What's gone in: the first balance, plus everything paid in since. */
  putIn: Cents;
  /** Returns since the balance before. */
  gain: Cents;
  /** The returns since the balance before are the provider's own figure (from a statement). */
  stated: boolean;
  /** What went in since the balance before was known (a statement or payslips said). */
  inKnown: boolean;
}

/** The goal's balances, oldest first, with each fund's value and the returns between them. */
export function kiwiHistory(b: Pick<Budget, 'settings' | 'payslips'>, goal: SavingsGoal): KiwiPoint[] {
  const readings = [...(goal.readings ?? [])];
  // A balance changed somewhere else (typed into the goal before readings were kept) is a reading too.
  if (!readings.some((r) => r.date === goal.asOf)) readings.push({ date: goal.asOf, balance: goal.balance });
  readings.sort((x, y) => x.date.localeCompare(y.date));
  const order = goal.funds ?? [];
  const out: KiwiPoint[] = [];
  readings.forEach((r, i) => {
    // Fund values: this day's, or the nearest day's split shared out over this balance.
    const own = r.funds && Object.keys(r.funds).length ? r.funds : undefined;
    const near = own ?? [...readings.slice(0, i)].reverse().find((x) => x.funds && Object.keys(x.funds).length)?.funds
      ?? readings.slice(i + 1).find((x) => x.funds && Object.keys(x.funds).length)?.funds;
    let funds: KiwiPoint['funds'] = [];
    let fundsEstimated = false;
    if (near) {
      const sum = Object.values(near).reduce((t, v) => t + v, 0);
      const scale = sum > 0 ? r.balance / sum : 0;
      funds = order.filter((f) => near[f.name] !== undefined).map((f) => ({ name: f.name, color: f.color, value: Math.round(near[f.name] * scale) }));
      fundsEstimated = !own || Math.abs(sum - r.balance) > 100;
    }
    if (i === 0) {
      out.push({ date: r.date, balance: r.balance, funds, fundsEstimated, returns: 0, putIn: r.balance, gain: 0, stated: false, inKnown: true });
      return;
    }
    const prev = out[i - 1];
    const went = contributedBetween(b, goal, prev.date, r.date);
    let returns = prev.returns + (r.balance - prev.balance) - went.amount;
    let stated = false;
    const earned = r.statement && statementEarned(r.statement);
    const from = r.statement ? out.findIndex((p) => p.date === r.statement!.since) : -1;
    if (earned !== undefined && from >= 0) { returns = out[from].returns + earned; stated = from === i - 1; }
    out.push({ date: r.date, balance: r.balance, funds, fundsEstimated, returns, putIn: r.balance - returns, gain: returns - prev.returns, stated, inKnown: went.known || stated });
  });
  return out;
}

/** What goes in each pay, from the latest payslip with KiwiSaver on it. */
export function kiwiPerPay(b: Pick<Budget, 'payslips'>): ReturnType<typeof slipContribution> | undefined {
  const slip = Object.entries(b.payslips ?? {}).filter(([, s]) => s.kiwisaver || s.employerKiwisaver).sort((x, y) => y[0].localeCompare(x[0]))[0]?.[1];
  return slip ? slipContribution(slip) : undefined;
}

/** A month on the KiwiSaver chart: what it was worth at the end of it, and what went in during it. */
export interface KiwiMonth {
  /** The last day shown for the month (the month's end, or the latest balance). */
  date: ISODate;
  balance: Cents;
  /** Everything put in by then: the first balance, plus every contribution since. */
  putIn: Cents;
  /** Put in during this month. */
  added: Cents;
  /** A real balance on this day (a statement, the bank, typed in); otherwise worked out between two. */
  actual: boolean;
}

const monthEnd = (d: ISODate): ISODate => {
  const [y, m] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/**
 * The goal month by month: its first balance, then the last day of each month up to its latest one.
 * A balance you have for that day is used as it is. Between two of them, what went in comes from the
 * account's own transactions (the bank connection's contributions) where there are any, the rest
 * spread evenly; and the returns grow evenly from one balance's to the next. So the chart has a shape
 * between statements. (The bank gives a balance a day: only each month's last is shown.)
 */
export function kiwiMonths(b: Pick<Budget, 'settings' | 'payslips' | 'accountTransactions'>, goal: SavingsGoal): KiwiMonth[] {
  const pts = kiwiHistory(b, goal);
  if (pts.length < 2) return pts.map((p) => ({ date: p.date, balance: p.balance, putIn: p.putIn, added: 0, actual: true }));
  const txns = (b.accountTransactions?.[goal.accountId] ?? []).filter((t) => t.amount > 0);
  const days = [pts[0].date], latest = pts[pts.length - 1].date;
  for (let d = monthEnd(days[0]); d < latest; d = monthEnd(addDays(d, 1))) if (d > days[0]) days.push(d);
  days.push(latest);
  // What went in by each day, for one stretch between two balances.
  const putInAt = (i: number, d: ISODate): Cents => {
    const a = pts[i], z = pts[i + 1];
    const need = z.putIn - a.putIn;
    const inside = txns.filter((t) => t.date > a.date && t.date <= z.date);
    const known = inside.reduce((t, x) => t + x.amount, 0);
    const upTo = inside.filter((t) => t.date <= d).reduce((t, x) => t + x.amount, 0);
    if (known <= 0) return a.putIn + Math.round((need * diffDays(a.date, d)) / Math.max(1, diffDays(a.date, z.date)));
    if (known >= need) return a.putIn + Math.round((upTo * need) / known);
    // The transactions start partway through: what they don't cover is spread over the time before them.
    const start = inside[0].date;
    const before = Math.min(1, diffDays(a.date, d) / Math.max(1, diffDays(a.date, start)));
    return a.putIn + Math.round((need - known) * before) + upTo;
  };
  const out: KiwiMonth[] = [];
  for (const d of days) {
    const real = pts.find((p) => p.date === d);
    let i = pts.findIndex((p, k) => k < pts.length - 1 && p.date <= d && pts[k + 1].date >= d);
    if (i < 0) i = pts.length - 2;
    const a = pts[i], z = pts[i + 1];
    const putIn = real ? real.putIn : putInAt(i, d);
    const returns = real ? real.returns : a.returns + ((z.returns - a.returns) * diffDays(a.date, d)) / Math.max(1, diffDays(a.date, z.date));
    const prev = out[out.length - 1];
    out.push({ date: d, balance: real ? real.balance : Math.round(putIn + returns), putIn, added: prev ? putIn - prev.putIn : 0, actual: !!real });
  }
  return out;
}
