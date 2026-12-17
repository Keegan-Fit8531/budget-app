import { addDays, todayISO, type ISODate } from '../../core/dates';
import { debtPay, projectedOwed } from '../../features/debts/logic/amounts';
import { heldDebtPaymentsIn, isHoldDisplayAccount } from '../../features/debts/logic/funding';
import { envelopeOn, setAsideOn } from '../setAside';
import { periodContaining, type Period } from '../periods';
import type { Budget, Cents } from '../../core/types';
import { paySplitLocked } from './freeze';
import { topsUp, exactTopUp, sentBeforeBudget } from './topUps';
import { bills, modeOf, exactNeed } from './outflows';
import { usualSteady, steadyFor, steadyPlain } from './steady';
import { buildFor, buildPlain } from './build';

/**
 * What payday sends to an account in a period, by its mode. The Planner and every balance projection
 * use this, so they always agree. `usual`: ignore a one-pay adjustment (what it would normally send).
 */
export function depositFor(b: Budget, accountId: string, p: Period, today: ISODate = todayISO(), opts: { usual?: boolean } = {}): Cents {
  if (!opts.usual) {
    const frozen = b.splitSent?.[p.start]?.[accountId];
    const override = b.overrides?.[p.start]?.[accountId];
    // Locked freeze is the cycle’s record; a hand edit (override ≠ freeze) still wins.
    if (frozen !== undefined && paySplitLocked(b, p, today)) {
      if (override !== undefined && !isHoldDisplayAccount(b, accountId) && override !== frozen) return override;
      return frozen;
    }
    // A one-pay adjustment (e.g. from Balance this pay) replaces the usual amount for that pay.
    if (override !== undefined && !isHoldDisplayAccount(b, accountId)) return override;
  }
  return liveDepositFor(b, accountId, p, today, opts);
}

/** Live (unfrozen) deposit amount — used to build the freeze snapshot and for unlocked pays. */
export function liveDepositFor(b: Budget, accountId: string, p: Period, today: ISODate, opts: { usual?: boolean } = {}): Cents {
  // Debt card whose money is held elsewhere (e.g. Gem → Misc bills): always show this pay's send amount
  // on the debt card. The money is in the hold account's send (a one-pay amount on the debt card, like
  // Optimise's extra, goes out from there too: `debtPaymentsIn`), so the totals leave this card out.
  if (isHoldDisplayAccount(b, accountId)) {
    return heldDebtPaymentsIn(b, accountId, p.start, p.end, opts).reduce((t, x) => t + x.amount, 0);
  }
  // A pay before the budget started (already split): what it actually sent.
  const sentEarlier = sentBeforeBudget(b, accountId, p);
  if (sentEarlier !== undefined) return sentEarlier;
  // A savings account whose goals have all passed their target date (e.g. after the wedding) gets nothing more.
  const goals = (b.savings ?? []).filter((g) => g.accountId === accountId);
  if (goals.length && goals.every((g) => g.targetDate && g.targetDate <= p.start)) return 0;
  const line = b.split.find((l) => l.accountId === accountId);
  const mode = modeOf(line);
  if (mode === 'exact') return topsUp(b, accountId) ? exactTopUp(b, accountId, p, today) : exactNeed(b, accountId, p);
  if (mode === 'smooth') return steadyFor(b, accountId, p, today);
  if (mode === 'build') return buildFor(b, accountId, p, today);
  const amount = line?.amount ?? 0;
  // A debt never gets more than it still owes (e.g. once a card is paid off, stop sending money).
  const debt = (b.debts ?? []).find((d) => d.accountId === accountId);
  if (debt && (debt.balance || debt.plans.length)) {
    // What it owed going into this pay: for a pay already under way, that's what it owes now plus the
    // payments that have gone out since (so its last payment doesn't turn into $0 once it's made).
    const since = (debt.paid ?? []).reduce((t, x) => t + (x.date >= p.start ? x.amount : 0), 0);
    return Math.min(amount, Math.max(0, projectedOwed(debt, b.settings, addDays(p.start, -1), debtPay(b, debt)) + since));
  }
  // A cost put aside or held in a month envelope is always sent, even with a fixed amount below it.
  return Math.max(amount, setAsideOn(b, accountId, p.start) + envelopeOn(b, accountId, p.start));
}

/**
 * What payday is meant to send, without reading balance-based steady/exact runs. Used to tell whether
 * a payday-morning balance already includes the deposit, and how much to count (calling depositFor here
 * would recurse through runStart). Steady and Build up: what `depositFor` sends the balance's own pay, the
 * run without the balance; counted at Steady's usual, Allowance storage's next Build up pay sent the gap.
 */
export function depositSansBalance(b: Budget, accountId: string, p: Period, today: ISODate = todayISO()): Cents {
  if (isHoldDisplayAccount(b, accountId)) {
    return heldDebtPaymentsIn(b, accountId, p.start, p.end).reduce((t, x) => t + x.amount, 0);
  }
  const override = b.overrides?.[p.start]?.[accountId];
  if (override !== undefined) return override;
  const start = b.settings.budgetStart;
  if (start && p.start < start) {
    const line = b.split.find((l) => l.accountId === accountId);
    const acc = b.accounts.find((a) => a.id === accountId);
    return acc?.kind === 'bank' && line && line.amount > 0 ? line.amount : 0;
  }
  const goals = (b.savings ?? []).filter((g) => g.accountId === accountId);
  if (goals.length && goals.every((g) => g.targetDate && g.targetDate <= p.start)) return 0;
  const line = b.split.find((l) => l.accountId === accountId);
  const mode = modeOf(line);
  if (mode === 'exact') return exactNeed(b, accountId, p);
  if (mode === 'smooth' || mode === 'build') return (mode === 'build' ? buildPlain : steadyPlain)(b, accountId, p, today) ?? usualSteady(b, accountId);
  return Math.max(line?.amount ?? 0, setAsideOn(b, accountId, p.start) + envelopeOn(b, accountId, p.start));
}

/** The latest balance reading in an account's history before `date` (none for a first balance). */
export function balanceBefore(b: Budget, accountId: string, date: ISODate): { amount: Cents; date: ISODate } | undefined {
  return (b.accountHistory?.[accountId] ?? [])
    .filter((e) => e.kind === 'balance' && e.date < date)
    .reduce<{ amount: Cents; date: ISODate } | undefined>((best, e) => (!best || e.date >= best.date ? e : best), undefined);
}

/**
 * A balance dated on payday against the last reading before it (from $0 with none): `up`, how much it has risen;
 * `credited` and `out`, that day's money in and out the bank shows (out: settled and pending lines, as the
 * balance the bank sends has pending ones taken off).
 */
export function paydayMoney(b: Budget, accountId: string, entry: { amount: Cents; asOf: ISODate }): { up: Cents; credited: Cents; out: Cents } {
  let credited = 0, out = 0;
  for (const t of b.accountTransactions?.[accountId] ?? []) {
    if (t.date !== entry.asOf) continue;
    if (t.amount > 0) credited += t.amount; else out -= t.amount;
  }
  for (const t of b.pendingTransactions?.[accountId] ?? []) if (t.date === entry.asOf && t.amount < 0) out -= t.amount;
  return { up: entry.amount - (balanceBefore(b, accountId, entry.asOf)?.amount ?? 0), credited, out };
}

/**
 * A balance dated on payday often still excludes that payday's deposit: pay can land late in the day, and the
 * split into this account may not have run. True when the balance still looks like the pre-deposit amount.
 * Every projection and the bill tracker ask this, so they agree. Landed and then that day's bills left before the
 * bank shows their lines ($1,000 sent, the $200 weekly transfer out: $800), the balance is up by the deposit less
 * those bills, so it's in; counted again, the Planner's end and Steady's amounts had the deposit twice.
 */
export function depositPending(b: Budget, accountId: string, entry: { amount: Cents; asOf: ISODate }, today: ISODate = todayISO()): boolean {
  const p = periodContaining(entry.asOf, b.settings);
  if (entry.asOf !== p.start) return false;
  const deposit = depositSansBalance(b, accountId, p, today);
  if (deposit <= 0) return false;
  const { up, credited, out } = paydayMoney(b, accountId, entry);
  // Money already paid into the account on payday (the split, or pay landing).
  if (credited >= deposit) return false;
  // What payday's money has added: the rise with the day's money out added back.
  const added = up + out;
  // The day's bills the bank doesn't show leaving yet, and what the balance is up by once the deposit is in and they've left.
  const unseen = Math.max(0, bills(b, accountId, entry.asOf, entry.asOf).reduce((t, o) => t + o.amount, 0) - out);
  const net = deposit - unseen;
  // In: up by that (within $1), or nearer it than nothing (spent a little since). Not in, it's up by nothing or down by
  // those bills. A first balance with no earlier reading counts from $0: $1,700 of a $1,739 send is in, $0 isn't.
  // Bills as big as the deposit: up by more than half the deposit (in before they left).
  return Math.abs(added - net) > 100 && 2 * added < (net > 0 ? net : deposit);
}
