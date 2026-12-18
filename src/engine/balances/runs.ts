import { addDays, type ISODate } from '../../core/dates';
import { asideMaxSaved, asideSpareNow, hasSetAsides, envelopeOn, setAsideOn } from '../setAside';
import { firstBudgetPay, periodContaining, shiftPeriod, type Period } from '../periods';
import type { Budget, Cents } from '../../core/types';
import { type Outflow, fundedOut, paidAfter } from './outflows';
import { depositSansBalance, depositPending } from './deposits';
import { priorLeftover } from './topUps';
import { paidBeforeDue, unpaidByBalanceDay } from './estimate';
import { envelopeHeld } from '../envelope';

// ---------------------------------------------------------------------------------------------
// Pay-by-pay runs: what payday sends an account worked out pay after pay from the balance you entered,
// so money left over (or a pay that sent more or less) carries into the next pay's amount. The Level
// amount (`level.ts`) and exact top-ups (`topUps.ts`) are runs; this file is what they share.
// ---------------------------------------------------------------------------------------------

/**
 * A pay sent less than its usual amount (e.g. paused while pay is short): whatever it's short of what the
 * pay puts aside is simply put aside less, not money the account is owed, so later pays don't catch it up.
 */
export const pausedAside = (b: Budget, accountId: string, date: ISODate, usual: Cents, sent: Cents): Cents =>
  sent >= usual ? 0 : Math.min(setAsideOn(b, accountId, date) + envelopeOn(b, accountId, date), usual - sent);

const RUN_PAYS = 40;

export interface PaySlot { date: ISODate; fixed?: Cents }

/**
 * Paydays from `pay` on (`count` of them, plus one more to close the last), each with any one-pay
 * adjustment, and every payment out of the account over that time. Worked out once per run.
 */
export function window(b: Budget, accountId: string, pay: Period, count: number): { slots: PaySlot[]; out: Outflow[] } {
  const slots: PaySlot[] = [];
  let p = pay;
  for (let i = 0; i <= count; i++) {
    slots.push({ date: p.start, fixed: b.overrides?.[p.start]?.[accountId] });
    p = shiftPeriod(p, 1, b.settings);
  }
  return { slots, out: fundedOut(b, accountId, pay.start, addDays(slots[count].date, -1)) };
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

/**
 * Where an account's pay-by-pay run starts: from the balance you entered (the next payday after it),
 * or with no balance (or `useBalance` false) from the budget's first pay with what the pay before it
 * left. Fixed as days pass, so a pay's amount doesn't change once its payday arrives.
 */
export function runStart(b: Budget, accountId: string, today: ISODate, useBalance: boolean): { pay: Period; bal: Cents; cursor: ISODate } {
  const entry = b.balances?.[accountId];
  // An account that keeps money put aside (a car fund): its balance is mostly that money, which isn't
  // there to pay the bills, so its amounts are worked out from the budget's start instead. When every
  // set-aside has a max (Haircut, up to $60), only up to the max is kept: the rest is spare for the bills.
  const capped = asideMaxSaved(b, accountId, entry?.asOf ?? today);
  const known = useBalance && entry && entry.asOf <= today && (!hasSetAsides(b, accountId) || capped !== undefined) ? entry : undefined;
  if (known) {
    // Payday morning before the split lands: count the deposit so later pays aren't topped up for a false short.
    const p = periodContaining(known.asOf, b.settings);
    const pending = depositPending(b, accountId, known, today) ? depositSansBalance(b, accountId, p, today) : 0;
    // Envelope money still unspent (Food shop's later weeks, this pay's gas) will be spent before the
    // next payday: it's spoken for, not a cushion. Counted as spare, an envelope account's next pay sent almost nothing.
    const held = envelopeHeld(b, accountId, known.asOf) + unpaidByBalanceDay(b, accountId, known.asOf, today)
      + (capped !== undefined ? Math.min(capped, asideSpareNow(b, accountId, known.asOf) ?? 0) : 0);
    // Costs after the balance's day the bank shows already paid (ahead): the run takes them off again, so add them back.
    const early = paidBeforeDue(b, accountId, known.asOf, today).reduce((t, o) => t + o.amount, 0);
    return { pay: shiftPeriod(p, 1, b.settings), bal: known.amount + pending - held + early, cursor: known.asOf };
  }
  const pay = firstBudgetPay(b, today);
  return { pay, bal: priorLeftover(b, accountId, today), cursor: addDays(pay.start, -1) };
}

/**
 * What's there for the run's first payday's money: the run's start, less what goes out between the balance's
 * day and that payday, and that payday's own morning bills (`early`, out before its pay is in).
 */
export const runOpening = (b: Budget, accountId: string, start: ReturnType<typeof runStart>, early: Cents): Cents =>
  start.bal - early - fundedOut(b, accountId, addDays(start.cursor, 1), addDays(start.pay.start, -1)).reduce((t, o) => t + o.amount, 0);

/**
 * How many pays a run covers: 40, and always at least up to the pay after today, or past `until` (a pay
 * further out being looked at). Without that, every pay after the 40th sent the 40th's amount and later
 * pays came up short.
 */
export function runLength(pay: Period, today: ISODate, s: Budget['settings'], until?: ISODate): number {
  const to = until && until > today ? until : today;
  let n = RUN_PAYS;
  for (let p = shiftPeriod(pay, RUN_PAYS - 1, s); p.start <= to; p = shiftPeriod(p, 1, s)) n++;
  return n;
}

/** A run reaching a far pay is worked out to the end of that pay's year, so the pays of one year share it. */
export const runUntil = (p: Period): ISODate => `${p.start.slice(0, 4)}-12-31`;

export interface Run { first: string; amounts: Map<string, Cents> }
const runCache = new WeakMap<Budget, Map<string, Run>>();

/** A run, worked out once per budget object and key (`runKey`): runs are asked for on every draw. */
export function cached(b: Budget, key: string, make: () => Run): Run {
  let byKey = runCache.get(b);
  if (!byKey) { byKey = new Map(); runCache.set(b, byKey); }
  let run = byKey.get(key);
  if (!run) { run = make(); byKey.set(key, run); }
  return run;
}

export const runKey = (b: Budget, kind: string, accountId: string, today: ISODate, useBalance: boolean) => JSON.stringify([
  kind, accountId, today, useBalance ? b.balances?.[accountId] ?? null : null, b.overrides,
  b.split.find((l) => l.accountId === accountId), b.items.filter((i) => i.accountId === accountId), b.settings,
  b.accounts.find((a) => a.id === accountId), b.savings?.filter((g) => g.accountId === accountId), b.debts?.filter((d) => d.accountId === accountId),
]);

export type RunOf = (b: Budget, id: string, today: ISODate, useBalance?: boolean, until?: ISODate) => Run;

/**
 * A pay's amount from a run: from the balance you entered; for a pay before that balance (e.g. the
 * pay you're in, already split) the amount the budget worked out for it without the balance; before
 * the budget, `before()`. Beyond the run: a longer run that reaches it.
 */
export function fromRun(b: Budget, accountId: string, p: Period, today: ISODate, run: RunOf, before: () => Cents): Cents {
  const r = run(b, accountId, today);
  const hit = r.amounts.get(p.start);
  if (hit !== undefined) return hit;
  if (p.start > r.first) {
    const far = run(b, accountId, today, true, runUntil(p)).amounts.get(p.start);
    if (far !== undefined) return far;
  }
  if (p.start < r.first) {
    if (b.balances?.[accountId]) {
      const plain = run(b, accountId, today, false).amounts.get(p.start);
      if (plain !== undefined) return plain;
    }
    return before();
  }
  return [...r.amounts.values()].pop()!;
}
