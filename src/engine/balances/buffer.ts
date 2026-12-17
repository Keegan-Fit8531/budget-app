import { fmtShort, todayISO, type ISODate } from '../../core/dates';
import { cash } from '../../core/money';
import type { Budget, Cents } from '../../core/types';
import { shiftPeriod, type Period } from '../periods';
import { depositFor } from './deposits';
import { beforeDeposit, fundedOut } from './outflows';
import { usualSteady } from './steady';

// ---------------------------------------------------------------------------------------------
// A steady account's buffer (Rent): how much of what's left after this pay's bills has to stay for
// later pays, worked out as a running balance. A weekly bill from a monthly pay gives 4- and 5-payment
// pays; the spare from the 4-payment pays in between covers a 5-payment one, so only the lowest the
// running balance falls below zero is held, not each 5-payment pay's own gap. The balance is checked on
// each payday's morning too: a bill that day comes out before the pay is in (`beforeDeposit`).
// ---------------------------------------------------------------------------------------------

/**
 * The lowest the running total of `nets` falls below zero (0 if it never does), and where:
 * `at` is the index of that lowest point (-1 when nothing needs holding).
 */
export function runningLow(nets: Cents[]): { buffer: Cents; at: number } {
  let run = 0;
  let low = 0;
  let at = -1;
  nets.forEach((n, i) => {
    run += n;
    if (run < low) { low = run; at = i; }
  });
  return { buffer: low < 0 ? -low : 0, at };
}

/** How far ahead the buffer looks: 12 pays, a year of monthly pays (each 5-payment pay in it). */
export const BUFFER_PAYS = 12;

export interface PayNet {
  period: Period; need: Cents; deposit: Cents;
  /** Of `need`: bills on its payday, which come out before the deposit is in. */
  early: Cents;
}

export interface PotBuffer {
  /** What's left after the bills before `nextPayday` (the start of the run). */
  left: Cents;
  nextPayday: ISODate;
  /** Held for later pays: the lowest the running balance falls below zero. */
  buffer: Cents;
  /** left − buffer. Negative = the pot can't cover its bills by `lowest`'s pay: that much short. */
  free: Cents;
  /**
   * The pays from `nextPayday` up to the lowest point, with what they need and get in total. `morning`: the
   * lowest point is that pay's payday morning, before its deposit is in (so `deposit` leaves it out).
   */
  lowest?: { period: Period; pays: number; need: Cents; deposit: Cents; morning: boolean };
  /** Each pay in the run. */
  run: PayNet[];
}

/**
 * The buffer for an account after `period`, given `left` = what's in it at the end of `period` after
 * its bills (for the pay you're in: balance − bills still to come; for a later pay: its projected end,
 * which includes the surplus built up before it). Runs the next `pays` pays on their real paydays, each
 * with what payday sends it then (`sends`: by default `depositFor`, so a changed or one-pay amount counts) less what's
 * due from its payday to the day before the next (`fundedOut`). Transfers in or out are already in `left`.
 */
export function potBuffer(b: Budget, accountId: string, period: Period, left: Cents, pays = BUFFER_PAYS, today: ISODate = todayISO(),
  sends: (p: Period) => Cents = (p) => depositFor(b, accountId, p, today)): PotBuffer {
  const run: PayNet[] = [];
  let p = period;
  for (let i = 0; i < pays; i++) {
    p = shiftPeriod(p, 1, b.settings);
    const out = fundedOut(b, accountId, p.start, p.end);
    const early = out.filter((o) => beforeDeposit(o, p.start)).reduce((t, o) => t + o.amount, 0);
    run.push({ period: p, need: out.reduce((t, o) => t + o.amount, 0), early, deposit: sends(p) });
  }
  // Two points a pay: its payday morning (early bills out, deposit not in yet), then its end.
  const { buffer, at } = runningLow(run.flatMap((r) => [-r.early, r.deposit - (r.need - r.early)]));
  const i = Math.floor(at / 2), morning = at % 2 === 0;
  const upTo = run.slice(0, i + 1);
  const lowest = at < 0 ? undefined : {
    period: run[i].period,
    pays: i + 1,
    need: upTo.reduce((t, r) => t + r.need, 0) - (morning ? run[i].need - run[i].early : 0),
    deposit: upTo.reduce((t, r) => t + r.deposit, 0) - (morning ? run[i].deposit : 0),
    morning,
  };
  return { left, nextPayday: period.nextPayday, buffer, free: left - buffer, lowest, run };
}

/**
 * The buffer an account needs at its usual payday amount (`usualSteady`, its average need; a one-pay amount you set
 * counts). Measure Accounts' Buffer with this, never `potBuffer`'s default: a Steady or Build up payday counts on what's
 * in the account and sends less by it, so by what paydays will send, all of it is needed and nothing is ever extra.
 * What's left beyond this is extra (`standing.ts`). Less than this isn't short: the paydays send more than usual.
 */
export function usualBuffer(b: Budget, accountId: string, period: Period, left: Cents, today: ISODate = todayISO()): PotBuffer {
  const usual = usualSteady(b, accountId);
  return potBuffer(b, accountId, period, left, BUFFER_PAYS, today, (p) => b.overrides?.[p.start]?.[accountId] ?? usual);
}

/**
 * The buffer in words, for a card's details:
 * "$350.25 left after bills before 18 Dec · $260.75 held for the 18 Dec pay (needs $2,000, gets $1,739.25) · $89.50 free".
 * When the lowest point is several pays away it names that pay and adds up the pays to it; when it's a
 * payday morning: "$400 needed for the 18 Dec payday morning ($400 comes out before pay is in) · $49.75 short".
 * With `usual` (`usualBuffer`'s, at the usual payday amount): "… at the usual $1,170 a payday · $80 extra", and
 * for less than that, "… $130 less: paydays send more than usual to make it up", as it isn't short.
 */
export function bufferLine(x: PotBuffer, usual?: Cents): string {
  const head = `${cash(x.left)} left after bills before ${fmtShort(x.nextPayday)}`;
  const at = usual !== undefined ? ` at the usual ${cash(usual)} a payday` : '';
  const spare = (c: Cents) => `${cash(c)} ${usual !== undefined ? 'extra' : 'free'}`;
  const low = x.lowest;
  if (!low || x.buffer <= 0) return `${head} · nothing to hold for the next ${x.run.length} pays${at} · ${spare(x.left)}`;
  const pay = `the ${fmtShort(low.period.start)} ${low.morning ? 'payday morning' : 'pay'}`;
  const why = low.pays === 1
    ? (low.morning ? `${cash(low.need)} comes out before pay is in` : `needs ${cash(low.need)}, gets ${cash(low.deposit)}`)
    : `the ${low.pays} pays to then need ${cash(low.need)}, get ${cash(low.deposit)}`;
  if (x.free >= 0) return `${head} · ${cash(x.buffer)} held for ${pay}${at} (${why}) · ${spare(x.free)}`;
  return usual !== undefined
    ? `${head} · ${cash(x.buffer)} needed for ${pay}${at} (${why}) · ${cash(-x.free)} less: paydays send more than usual to make it up`
    : `${head} · ${cash(x.buffer)} needed for ${pay} (${why}) · ${cash(-x.free)} short`;
}
