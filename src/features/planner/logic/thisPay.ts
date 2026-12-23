import type { ISODate } from '../../../core/dates';
import type { Budget, Cents, PaydayMode } from '../../../core/types';
import { freezePaySplit, keepSplitChange, unfreezePaySplit } from '../../../engine/balances/freeze';
import { clearPaydayMove, type Period } from '../../../engine/periods';

// ---------------------------------------------------------------------------------------------
// Amounts set for one pay only, from the Planner: "What's different this pay" (Change / Reset) and
// "Reset to defaults".
// ---------------------------------------------------------------------------------------------

/** Forget the amount recorded for a pay: one whose payday hasn't passed is unlocked, to be planned again (one that has stays locked). */
function forgetPay(b: Budget, start: ISODate, today: ISODate): void {
  delete b.payActuals[start];
  if (!(start < today)) unfreezePaySplit(b, start);
}

/**
 * The pay received for `period` (typed in the Planner's Pay pop-up), or with null back to the expected pay.
 * Recording it locks that pay's split.
 */
export function recordPay(b: Budget, period: Period, amount: Cents | null, today: ISODate): void {
  if (amount === null) forgetPay(b, period.start, today);
  else {
    b.payActuals[period.start] = amount;
    freezePaySplit(b, period, today);
  }
}

/** Remove a recorded pay with its payslip (Settings → Pay history). A payday the payslip moved goes back to its usual day. */
export function removePay(b: Budget, start: ISODate, today: ISODate): void {
  forgetPay(b, start, today);
  if (b.payslips) delete b.payslips[start];
  clearPaydayMove(b, start);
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
