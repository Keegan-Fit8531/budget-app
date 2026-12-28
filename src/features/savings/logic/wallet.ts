import type { ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Cents, SavingsGoal } from '../../../core/types';

// ---------------------------------------------------------------------------------------------
// A goal's fund and the wallet beside it: cash with the same provider that isn't in the fund yet
// (Kernel's Save and Wallet). The goal's balance is the two together.
// ---------------------------------------------------------------------------------------------

/** A goal's balance as its fund (the bank's figure) and its wallet (the rest). They always add up to the balance. */
export function walletParts(goal: SavingsGoal): { fund: Cents; wallet: Cents } {
  const wallet = goal.bankBalance ? Math.max(0, goal.balance - goal.bankBalance.amount) : 0;
  return { fund: goal.balance - wallet, wallet };
}

/** The line under a goal's balance saying what it's made of, when it has money in a wallet. */
export function walletLine(goal: SavingsGoal): string | undefined {
  const { fund, wallet } = walletParts(goal);
  return goal.wallet && wallet ? `Fund ${cash(fund)} · Wallet ${cash(wallet)}` : undefined;
}

/**
 * What a goal with a balance from the bank connection holds, with the moves its figures don't have yet.
 * Money goes into the wallet first, then on to the fund, and the bank only shows the first half of that:
 * - a wallet from the bank too: both figures, plus every move after the later of them;
 * - a wallet typed in: what the two held that day plus every move after it, however much has gone from one to the
 *   other (adding the fund's newer figure to the typed one would count that money twice). Never less than
 *   the fund's own figure, which has its interest in it.
 * Each move's `counted` is set to match.
 */
export function settleWithWallet(goal: SavingsGoal, today: ISODate): void {
  const fund = goal.bankBalance, w = goal.wallet;
  if (!fund) return;
  const later = w && w.asOf > fund.asOf ? w.asOf : fund.asOf;
  const typed = w && w.fund !== undefined ? w.fund + w.amount : undefined;
  const since = typed !== undefined ? w!.asOf : later;
  let latest = later, moved = 0, movedLater = 0;
  for (const m of goal.bankMoves ?? []) {
    m.counted = m.date > since ? m.amount : 0;
    moved += m.counted;
    if (m.date > later) movedLater += m.amount;
    if (m.counted && m.date > latest) latest = m.date;
  }
  const total = typed !== undefined ? Math.max(typed + moved, fund.amount + movedLater) : fund.amount + (w?.amount ?? 0) + moved;
  goal.balance = Math.max(0, total);
  goal.asOf = latest < today ? latest : today;
}

/** The fund and wallet as typed in: the wallet is kept, and carried on from as money moves (`settleWithWallet`). */
export function typeWallet(goal: SavingsGoal, fund: Cents, wallet: Cents, today: ISODate): void {
  if (goal.bankBalance?.amount !== fund) goal.bankBalance = { amount: fund, asOf: today };
  goal.wallet = { amount: wallet, asOf: today, fund };
  settleWithWallet(goal, today);
}
