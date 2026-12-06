import { addDays, todayISO, type ISODate } from '../../core/dates';
import type { Budget, Cents } from '../../core/types';
import { averageNeed } from '../plan';
import type { Period } from '../periods';
import { fundedOut, paidAfter, type Outflow } from './outflows';
import { cached, fromRun, runKey, runLength, runStart, window, type Run } from './steady';

// ---------------------------------------------------------------------------------------------
// "Build up" (`SplitLine.mode` 'build'): each payday looks only as far as the next pay that needs more
// than the account's average (a 5-Friday rent pay) and shares what's still due up to then evenly over
// the paydays left, less what's in the account now. So the account builds up in the 4-Friday pays and
// is back to about $0 after each 5-Friday one. A pay's Fridays run to the next payday's morning: rent on a Friday
// payday comes out before that pay is in (`beforeDeposit`). Money moved in or out changes the next payday's amount.
// ---------------------------------------------------------------------------------------------

/** How far ahead a stretch can reach: a year of pays. With no bigger pay in it, the stretch is just this pay. */
const STRETCH_PAYS = 13;

/** Rounding for the pays before the bigger one: the account's own (`Account.round`), else $10. */
export const buildStep = (b: Budget, accountId: string): Cents => b.accounts.find((a) => a.id === accountId)?.round || 1000;

/**
 * One payday's amount. `needs[0]` is what this payday's money pays for (`depositNeeds`), then the pays after
 * it; `balance` is what's in the account once this payday's morning bills are out. The stretch ends at the first pay needing more than `average`. Its last
 * pay sends exactly what's left to find; earlier ones send an even share, rounded to `step`, and never
 * less than their own bills.
 */
export function buildAt(needs: Cents[], balance: Cents, average: Cents, step: Cents): Cents {
  let end = needs.findIndex((n) => n > average);
  if (end < 0) end = 0;
  const due = needs.slice(0, end + 1).reduce((t, n) => t + n, 0) - balance;
  if (end === 0) return Math.max(0, due);
  const share = Math.round(due / (end + 1) / step) * step;
  return Math.max(0, share, needs[0] - balance);
}

/**
 * What each payday's money has to pay for, to the next payday's money: `needs[i]` is from slot i's deposit
 * up to slot i + 1's, so it takes in the bills on that next payday, which come out before its pay is in
 * (`beforeDeposit`). `early` is the first payday's own such bills, paid from what's there before it.
 */
export function depositNeeds(slots: { date: ISODate }[], out: Outflow[]): { needs: Cents[]; early: Cents } {
  const needs = slots.slice(0, -1).map(() => 0);
  let early = 0, k = -1;
  for (const o of out) {
    while (k + 1 < slots.length && paidAfter(slots[k + 1].date, o)) k++;
    if (k < 0) early += o.amount;
    else if (k < needs.length) needs[k] += o.amount;
  }
  return { needs, early };
}

/** Build-up amounts pay by pay from the balance you entered (as Steady's run: `steady.ts`). Cached. */
function buildRun(b: Budget, accountId: string, today: ISODate, useBalance = true, until?: ISODate): Run {
  return cached(b, runKey(b, 'build', accountId, today, useBalance) + (until ?? ''), () => {
    const start = runStart(b, accountId, today, useBalance);
    const count = runLength(start.pay, today, b.settings, until);
    // One slot more than the needs, so the last one takes in its next payday's morning bills.
    const { slots, out } = window(b, accountId, start.pay, count + STRETCH_PAYS + 1);
    const { needs, early } = depositNeeds(slots.slice(0, -1), out);
    let bal = start.bal - early - fundedOut(b, accountId, addDays(start.cursor, 1), addDays(start.pay.start, -1)).reduce((t, o) => t + o.amount, 0);
    const average = averageNeed(b, accountId);
    const step = buildStep(b, accountId);
    const amounts = new Map<string, Cents>();
    for (let i = 0; i < count; i++) {
      const amt = buildAt(needs.slice(i, i + STRETCH_PAYS), bal, average, step);
      amounts.set(slots[i].date, amt);
      bal += (slots[i].fixed ?? amt) - needs[i];
    }
    return { first: slots[0].date, amounts };
  });
}

/** What a Build up account's payday sends (before any one-pay adjustment). */
export function buildFor(b: Budget, accountId: string, p: Period, today: ISODate = todayISO()): Cents {
  return fromRun(b, accountId, p, today, buildRun, () => Math.round(averageNeed(b, accountId)));
}
