import { depositFor } from '../../../engine/balances/deposits';
import { modeOf } from '../../../engine/balances/outflows';
import { autoPays } from '../../../engine/rebalance';
import type { ISODate } from '../../../core/dates';
import type { Period } from '../../../engine/periods';
import type { Budget, Cents, PaydayMode } from '../../../core/types';

/** Short labels for the payday-amount control in account settings. */
export const PAYDAY_MODE_LABEL: Record<PaydayMode, string> = {
  fixed: 'Set amount',
  smooth: 'Level amount',
  exact: "This pay's costs",
};

/** What each option does, shown under the control. */
export const PAYDAY_MODE_HINT: Record<PaydayMode, string> = {
  fixed: 'You type the figure. It stays the same every payday.',
  smooth: 'Sends the least that, sent every payday, keeps the account above $0 for the next year. 5-week pays and bills that move with payday are covered by a small buffer, and the amount only changes when your costs do.',
  exact: 'Sends exactly what this pay needs — more in a 5-week pay, less in a 4-week pay.',
};

export interface ModeOutlook {
  /** The next pays a change of mode reaches (`autoPays`: not one payday has already split). */
  pays: Period[];
  inUse: PaydayMode;
  rows: { mode: PaydayMode; amounts: Cents[] }[];
  /** Pays where the mode in use doesn't send its own amount: a one-pay change, by balancing or by you. */
  notes: { start: ISODate; sends: Cents; own: Cents; why: string }[];
}

/**
 * What each mode would send an account over the next pays, so the choice shows what it changes. The mode in
 * use is what payday really sends; another is worked out as choosing it leaves the account (`setMode` drops its
 * one-pay changes) but before balancing runs again: balancing every mode on each draw took seconds.
 */
export function modeOutlook(b: Budget, accountId: string, modes: PaydayMode[], today: ISODate, count = 4): ModeOutlook {
  const pays = autoPays(b, today).slice(0, count);
  const inUse = modeOf(b.split.find((l) => l.accountId === accountId));
  const rows = modes.map((mode) => {
    if (mode === inUse) return { mode, amounts: pays.map((p) => depositFor(b, accountId, p, today)) };
    const overrides = Object.fromEntries(Object.entries(b.overrides ?? {}).map(([start, o]) => {
      if (!o || !(accountId in o) || !pays.some((p) => p.start === start)) return [start, o];
      const rest = { ...o };
      delete rest[accountId];
      return [start, rest];
    }));
    const line = { accountId, amount: 0, ...b.split.find((l) => l.accountId === accountId), mode, auto: undefined };
    const copy: Budget = { ...b, overrides, split: [...b.split.filter((l) => l.accountId !== accountId), line] };
    return { mode, amounts: pays.map((p) => depositFor(copy, accountId, p, today)) };
  });
  const notes: ModeOutlook['notes'] = [];
  for (const p of pays) {
    const set = b.overrides?.[p.start]?.[accountId];
    if (set === undefined) continue;
    const own = depositFor(b, accountId, p, today, { usual: true });
    if (own === set) continue;
    const auto = b.autoBalanced?.[p.start]?.[accountId];
    notes.push({ start: p.start, sends: set, own, why: auto?.to === set ? `Balancing: ${auto.reason}` : 'Set for this pay only.' });
  }
  return { pays, inUse, rows, notes };
}
