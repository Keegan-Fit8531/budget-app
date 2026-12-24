import { freezeLockedPays } from '../engine/balances/freeze';
import { autoBalance } from '../engine/rebalance';
import { debtPay, orderCost } from '../features/debts/logic/amounts';
import { fitPlansToBalance, redateEarlyPaid, settleDue } from '../features/debts/logic/payments';
import { syncGemToRecommended } from '../features/debts/logic/funding';
import { repairGemPlans } from '../features/debts/logic/gem/repair';
import { employerIn } from '../features/savings/logic/kiwisaver';
import { todayISO } from '../core/dates';
import { withoutCopies } from '../services/reader/check/duplicates';
import { joinTwiceNoted } from '../services/bank/cardPayments';
import { endingOf } from '../services/bank/csv';
import { dropCopiedMoves } from '../services/bank/goalMoves';
import { repairBudget } from '../core/repair';
import type { Budget } from '../core/types';

// How a budget is made current when it's loaded (this browser, the repo, a backup, a saved copy). No React,
// so scripts and tests can load a budget exactly as the app does (see scripts/inspect.ts).

/**
 * Fill in what older saves (or a backup, or the copy in the repo) may be missing. First, pieces no page
 * can use are fixed or set aside (`core/repair.ts`), each described in `notes` when it's passed.
 */
export function tidy(b: Budget, notes?: string[]): Budget {
  const repaired = repairBudget(b);
  notes?.push(...repaired);
  // Lines saved before payday modes existed get an explicit mode.
  for (const line of b.split) {
    if (!line.mode) line.mode = line.auto ? 'exact' : 'fixed';
    delete line.auto;
    // Build up is now the Level amount. It sent $10 steps, so an account without its own rounding keeps them.
    if ((line.mode as string) === 'build') {
      line.mode = 'smooth';
      const a = b.accounts.find((x) => x.id === line.accountId);
      if (a && !a.round) a.round = 1000;
    }
  }
  b.flags = b.flags ?? [];
  b.debts = b.debts ?? [];
  // Envelopes were saved as monthEnvelope (+ envelopeSpan once weeks came in): now one `envelope` field.
  for (const i of b.items) {
    if (i.monthEnvelope && !i.envelope) i.envelope = i.envelopeSpan ?? 'month';
    delete i.monthEnvelope;
    delete i.envelopeSpan;
  }
  b.savings = b.savings ?? [];
  // Costs named as set-asides (e.g. "Service set-aside") were always money kept in the account, never
  // paid out: say so once. Unticking "Put aside" afterwards sticks.
  if (!b.flags.includes('set-aside-costs')) {
    for (const i of b.items) if (i.frequency !== 'once' && /set.?aside/i.test(`${i.name} ${i.note ?? ''}`)) i.setAside = true;
    b.flags.push('set-aside-costs');
  }
  // Scooter gas takes the small fills (under $40; the car's are $80+) and Car gas the rest, once (change it
  // on the cost after). A limit of $50 was set automatically by 'scooter-gas-under-50', so it moves too.
  if (!b.flags.includes('scooter-gas-under-40')) {
    const auto = b.flags.includes('scooter-gas-under-50') ? 5000 : undefined;
    for (const i of b.items) if (i.envelope && /scooter/i.test(i.name) && i.envelopeUnder === auto) i.envelopeUnder = 4000;
    b.flags.push('scooter-gas-under-40');
  }
  // The wedding fund's balanced amounts round to $50, once (you can change it on the account after).
  if (!b.flags.includes('wedding-round-50')) {
    for (const g of b.savings) {
      const a = b.accounts.find((x) => x.id === g.accountId);
      if (a && /wedding/i.test(g.name) && a.round === undefined) a.round = 5000;
    }
    b.flags.push('wedding-round-50');
  }
  // A statement that set the balance but not every plan left plans adding up to more than it: bring them
  // down once (statements and typed balances do this themselves now). Only where the balance is newest.
  if (!b.flags.includes('plans-fit-balance')) {
    for (const d of b.debts) {
      if (d.balance && d.plans.every((p) => p.asOf <= d.balance!.asOf)) fitPlansToBalance(d, d.balance.asOf);
    }
    b.flags.push('plans-fit-balance');
  }
  // An early card payment was counted as paid under the later paydays it cleared, so those pays counted it
  // twice: move those to the day it was paid, once.
  if (!b.flags.includes('early-paid-redated')) {
    for (const d of b.debts) redateEarlyPaid(d, b.settings, todayISO());
    b.flags.push('early-paid-redated');
  }
  // Exports and statements read before `newTransactions` knew their wording and dates kept the bank's rows twice, and
  // so the card payments and savings moves noted from them (a card payment also when it settled): one of each, once.
  if (!b.flags.includes('copies-dropped')) {
    dropCopies(b);
    b.flags.push('copies-dropped');
  }
  // An account's number ending was the account part only, the same for every account at one bank ("4321"),
  // so an export never matched one: take it from the full number with its suffix ("4321-53"), once.
  if (!b.flags.includes('endings-with-suffix')) {
    for (const a of b.accounts) { const e = a.number ? endingOf(a.number) : undefined; if (e) a.ending = e; }
    b.flags.push('endings-with-suffix');
  }
  // An Afterpay order joined from pieces saved one payment each kept a piece's total, under what's left
  // ("$0 of $50.63 paid"): its total from "3 of 4" (`orderCost`), once.
  if (!b.flags.includes('afterpay-order-cost')) {
    for (const d of b.debts) for (const p of d.plans) {
      if (p.type === 'afterpay' && p.instalments?.length) p.original = Math.max(p.original, p.remaining, orderCost(p.instalments));
    }
    b.flags.push('afterpay-order-cost');
  }
  // Gem plan end dates were a statement month short, and a deal answered again in Plan check was a plan twice: once.
  if (!b.flags.includes('gem-plans-repaired')) {
    for (const d of b.debts ?? []) repairGemPlans(d, todayISO());
    b.flags.push('gem-plans-repaired');
  }
  // A payslip's employer KiwiSaver was saved as printed: before its tax, after it, or the tax itself. After it, once.
  if (!b.flags.includes('employer-kiwisaver-after-tax')) {
    for (const s of Object.values(b.payslips ?? {})) if (s?.employerKiwisaver) s.employerKiwisaver = employerIn(s);
    b.flags.push('employer-kiwisaver-after-tax');
  }
  return b;
}

/** Insights and each account's months counted these twice. No balance changes. */
function dropCopies(b: Budget): void {
  for (const [id, list] of Object.entries(b.accountTransactions ?? {})) {
    const kept = withoutCopies(list, 'account'), copies = list.filter((t) => !kept.includes(t));
    b.accountTransactions![id] = kept;
    joinTwiceNoted(b, id, copies);
    dropCopiedMoves(b, id, copies);
  }
  for (const d of b.debts ?? []) if (d.transactions) d.transactions = withoutCopies(d.transactions, 'debt');
}

/**
 * Make a budget current as of today, wherever it came from (this browser, the repo, a backup, a
 * saved copy): locked pays keep their split, payments due before today count as paid, then
 * upcoming pays are balanced.
 */
export function bringUpToDate(b: Budget, notes?: string[]): Budget {
  tidy(b, notes);
  // Snapshot locked pays before settleDue, so a live debt figure can’t collapse before we freeze it.
  freezeLockedPays(b);
  settleAll(b);
  // Gem Visa: always follow Latitude's recommended allocation into Misc bills (statement day).
  syncGemToRecommended(b);
  return autoBalance(b);
}

/** Count instalments and plan payments dated before today as paid (they're automatic). */
function settleAll(b: Budget) {
  const today = todayISO();
  for (const d of b.debts ?? []) settleDue(d, b.settings, today, debtPay(b, d));
}
