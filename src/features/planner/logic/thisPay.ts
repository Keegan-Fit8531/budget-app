import type { ISODate } from '../../../core/dates';
import type { Budget, Cents, PaydayMode } from '../../../core/types';
import { freezePaySplit, keepSplitChange, unfreezePaySplit } from '../../../engine/balances/freeze';
import type { Period } from '../../../engine/periods';

// ---------------------------------------------------------------------------------------------
// Amounts set for one pay only, from the Planner: "What's different this pay" (Change / Reset) and
// "Reset to defaults".
// ---------------------------------------------------------------------------------------------

/**
 * The pay received for `period` (typed in the Planner's Pay pop-up), or with null back to the expected pay.
 * Recording it locks that pay's split; clearing it unlocks a pay whose payday hasn't passed (one that has stays locked).
 */
export function recordPay(b: Budget, period: Period, amount: Cents | null, today: ISODate): void {
  if (amount === null) {
    delete b.payActuals[period.start];
    if (!(period.start < today)) unfreezePaySplit(b, period.start);
  } else {
    b.payActuals[period.start] = amount;
    freezePaySplit(b, period, today);
  }
}

/**
 * Set an account's amount for one pay only, or with null put it back to its usual amount. A pay that's
 * already been split froze what it sent (`splitSent`, one-pay amounts there at the time included), so the
 * frozen figure is kept in step, or it would go on sending the old amount (and the morning's copy of the
 * split isn't put back over it: `keepSplitChange`).
 */
export function setThisPay(b: Budget, start: ISODate, accountId: string, amount: Cents | null): void {
  const o = { ...(b.overrides?.[start] ?? {}) };
  if (amount === null) delete o[accountId]; else o[accountId] = amount;
  b.overrides = b.overrides ?? {};
  if (Object.keys(o).length) b.overrides[start] = o; else delete b.overrides[start];
  const sent = b.splitSent?.[start];
  if (sent) {
    if (amount === null) delete sent[accountId];
    else sent[accountId] = amount;
    keepSplitChange(b, start);
  }
}

/**
 * An amount you set for one pay (Change, or Put it to work's extra) is in play, even one balancing has since
 * lowered (savings give way when a pay is short): "Back to auto" (`setThisPay(…, null)`) takes it out. An amount
 * balancing set by itself is already auto.
 */
export function setForThisPay(b: Budget, start: ISODate, accountId: string): boolean {
  const set = b.overrides?.[start]?.[accountId];
  const auto = b.autoBalanced?.[start]?.[accountId];
  return set !== undefined && !(auto && auto.to === set && auto.prev === null);
}

/**
 * Reset a pay to defaults: every account's amount for that pay only goes (as `setThisPay(…, null)` does
 * for one, frozen split included), and the payday amounts balancing changed go back (`modes`, from
 * `modeMemory.ts` → `takeModes`).
 */
export function resetPay(b: Budget, start: ISODate, modes: Record<string, string>): void {
  for (const id of Object.keys(b.overrides?.[start] ?? {})) setThisPay(b, start, id, null);
  for (const [id, m] of Object.entries(modes)) {
    const l = b.split.find((x) => x.accountId === id);
    if (l) l.mode = m as PaydayMode;
  }
}
