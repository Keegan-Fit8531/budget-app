import { todayISO, type ISODate } from '../../core/dates';
import { averageNeed } from '../plan';
import { periodContaining, shiftPeriod, type Period } from '../periods';
import type { Budget, Cents } from '../../core/types';
import { cached, depositNeeds, fromRun, pausedAside, runKey, runLength, runOpening, runStart, window, type Run } from './runs';

// ---------------------------------------------------------------------------------------------
// "Level amount" (`SplitLine.mode` 'smooth'): each payday sends the smallest amount that, sent every payday,
// keeps the account at $0 or more on every payday morning for the next year (`LEVEL_PAYS`). That's the highest
// of (what the next k pays pay for − what's in it) ÷ k, for k = 1 to 12, rounded up to the account's rounding.
// So 5-week pays, bills that land in the pay before when payday moves for a weekend, and a debt winding down are
// spread out: the amount steps down as costs end, and goes up only when costs do. A pay at most a step (`HOLD`, or
// the rounding if bigger) below the one before keeps that one's amount, so it doesn't wobble by a few dollars.
// Money moved in lowers the next pays a little each, rather than one pay a lot, which would jump back up after.
// ---------------------------------------------------------------------------------------------

/** How far ahead a level amount looks: a year of pays, so each 5-week pay and yearly bill in it is covered. */
export const LEVEL_PAYS = 12;

/** A level amount this much or less below the pay before's (or the account's rounding, if more) keeps that pay's. */
const HOLD = 1000;

/** The account's rounding (`Account.round`, e.g. 1000 = $10), or 0 for exact cents. */
export const levelStep = (b: Budget, accountId: string): Cents => b.accounts.find((a) => a.id === accountId)?.round || 0;

const roundUp = (c: Cents, step: Cents): Cents => (step ? Math.ceil(Math.round(c) / step) * step : Math.ceil(c));

/** The long-run average a level account needs, rounded up: what a pay counts on when there's nothing else to go on. */
export const usualLevel = (b: Budget, accountId: string) => roundUp(averageNeed(b, accountId), levelStep(b, accountId));

/**
 * One payday's level amount. `needs[0]` is what this payday's money pays for (`depositNeeds`: to the next payday's
 * morning), then each pay after it; `fixed[k]` an amount set for that later pay (counted as it is; `fixed[0]` is
 * ignored); `balance` what's in the account once this payday's morning bills are out. `prev`: the pay before's
 * amount, kept when this one is at most a step below it.
 */
export function levelAt(needs: Cents[], fixed: (Cents | undefined)[], balance: Cents, step: Cents, prev?: Cents): Cents {
  let due = 0, set = 0, free = 0, peak = 0;
  needs.forEach((n, k) => {
    due += n;
    if (k > 0 && fixed[k] !== undefined) set += fixed[k]!; else free++;
    peak = Math.max(peak, (due - balance - set) / free);
  });
  const amount = roundUp(peak, step);
  return prev !== undefined && prev >= amount && prev - amount <= Math.max(step, HOLD) ? prev : amount;
}

/** Level amounts pay by pay from the balance you entered (`runs.ts`). Cached per budget and the inputs that matter. */
function levelRun(b: Budget, accountId: string, today: ISODate, useBalance = true, until?: ISODate): Run {
  return cached(b, runKey(b, 'level', accountId, today, useBalance) + (until ?? ''), () => {
    const start = runStart(b, accountId, today, useBalance);
    const count = runLength(start.pay, today, b.settings, until);
    // One slot more than the needs, so the last one takes in its next payday's morning bills.
    const { slots, out } = window(b, accountId, start.pay, count + LEVEL_PAYS + 1);
    const { needs, early } = depositNeeds(slots.slice(0, -1), out);
    const step = levelStep(b, accountId);
    let bal = runOpening(b, accountId, start, early);
    // The pay before the run's first: what payday sent it once locked (`splitSent`), else the level amount the budget
    // worked out for it. Without it, each new balance started the run afresh and its first pay could drop by up to a step.
    const before = shiftPeriod(start.pay, -1, b.settings).start;
    let prev: Cents | undefined = b.splitSent?.[before]?.[accountId]
      ?? (useBalance ? levelRun(b, accountId, today, false).amounts.get(before) : undefined);
    const amounts = new Map<string, Cents>();
    for (let i = 0; i < count; i++) {
      const date = slots[i].date;
      const amt = levelAt(needs.slice(i, i + LEVEL_PAYS), slots.slice(i, i + LEVEL_PAYS).map((s) => s.fixed), bal, step, prev);
      amounts.set(date, amt);
      prev = amt;
      const sent = slots[i].fixed ?? amt;
      bal += sent - needs[i] + pausedAside(b, accountId, date, amt, sent);
    }
    return { first: slots[0].date, amounts };
  });
}

/** What a pay sends worked out without the entered balance: as `fromRun` does for the balance's own pay. */
export const levelPlain = (b: Budget, accountId: string, p: Period, today: ISODate): Cents | undefined =>
  levelRun(b, accountId, today, false).amounts.get(p.start);

/** The level amount a pay sends (before any one-pay adjustment), worked out from what's left by then. */
export function levelFor(b: Budget, accountId: string, p: Period, today: ISODate = todayISO()): Cents {
  return fromRun(b, accountId, p, today, levelRun, () => usualLevel(b, accountId));
}

/**
 * The level amounts from the next payday on (`count` pays): the next payday's, then each pay the amount
 * changes. For words like "Sends $1,870 next payday, then $1,800 from 19 Feb".
 */
export function levelSteps(b: Budget, accountId: string, today: ISODate = todayISO(), count = LEVEL_PAYS): { start: ISODate; amount: Cents }[] {
  const steps: { start: ISODate; amount: Cents }[] = [];
  let p = shiftPeriod(periodContaining(today, b.settings), 1, b.settings);
  for (let i = 0; i < count; i++) {
    const amount = levelFor(b, accountId, p, today);
    if (!steps.length || steps[steps.length - 1].amount !== amount) steps.push({ start: p.start, amount });
    p = shiftPeriod(p, 1, b.settings);
  }
  return steps;
}
