import { fmtShort, monthName } from '../core/dates';
import type { Period } from '../engine/periods';

/**
 * The one short line under the Accounts and Debts titles (`DayPicker.tsx`): this pay and how far into it
 * today is, or another pay by its month, then the day picked if there is one. Not "Next pay · 18 Jan": a
 * pay's last day on its own read as the month after. The page's first figure says which day it shows
 * ("Owed on …", "Estimated on …"), and a pay's dates don't fit beside the buttons on a phone.
 */
export function payLine({ offset, view, day, today, picked, dayIdx }: {
  /** Pays after the one you're in now (0: this pay). */
  offset: number; view: Period; day: string; today: string; picked: boolean; dayIdx: number;
}): string {
  const name = offset === 0 ? 'This pay' : `${monthName(view.start)} pay`;
  return day === today ? `${name} · day ${dayIdx + 1} of ${view.days}` : picked ? `${name} · ${fmtShort(day)}` : name;
}
