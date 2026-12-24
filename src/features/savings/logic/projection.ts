import type { ISODate } from '../../../core/dates';
import type { Budget, Cents, SavingsGoal } from '../../../core/types';
import { budgetPeriod, shiftPeriod, type Period } from '../../../engine/periods';
import { fundedIn } from '../../../engine/plan';
import { fundCostsDue } from './goalcosts';
import { firstPayToCome } from './savings';

// ---------------------------------------------------------------------------------------------
// The savings projection (SavingsChart.tsx): what some goals hold between them now, then at the end of each pay to come.
// ---------------------------------------------------------------------------------------------

export interface ProjectedPay {
  /** The pay it's at the end of. None for the first: what's there now. */
  period?: Period;
  balance: Cents;
  /** What goes in during it: from payday, from others each pay, and gifts expected. */
  added: Cents;
  /** What the fund pays out for costs. */
  paidOut: Cents;
}

/** The furthest it looks ahead: 5 years of pays. */
const FURTHEST = 60;

/**
 * Now, then each pay to come, until nothing more goes in or out (a wedding that's paid for): after that it's only a flat line.
 * A single goal with a date stops there. `b` is the store's own budget, so the engine's caches for it are used.
 */
export function projection(b: Budget, goals: SavingsGoal[], today: ISODate): ProjectedPay[] {
  const sent = (g: SavingsGoal, p: Period) => fundedIn(b, g.accountId, p) + (g.otherPerPay ?? 0);
  // A goal's balance already holds the pay it was last updated in, so that pay adds nothing more (it would be counted twice).
  // Pays since then that came before this one are in it from the start. This one's is what it adds, even once payday has sent it.
  const first = new Map(goals.map((g) => [g.id, firstPayToCome(b, g, today)]));
  let p = budgetPeriod(b, today), balance = goals.reduce((t, g) => t + g.balance, 0);
  for (const g of goals) for (let q = first.get(g.id)!, n = 0; q.start < p.start && n < 120; q = shiftPeriod(q, 1, b.settings), n++) balance += sent(g, q);

  const out: ProjectedPay[] = [{ balance, added: 0, paidOut: 0 }];
  const dates = goals.flatMap((g) => (g.targetDate && g.targetDate >= today ? [g.targetDate] : [])).sort();
  const until = goals.length === 1 ? dates[0] : undefined;
  for (let i = 0; i < FURTHEST && (!i || !until || p.start < until); i++, p = shiftPeriod(p, 1, b.settings)) {
    const { start, end } = p, due = (d: ISODate) => d >= start && d <= end;
    const gifts = goals.flatMap((g) => g.gifts ?? []).reduce((t, x) => t + (!x.received && due(x.date) ? x.amount : 0), 0);
    const added = gifts + goals.reduce((t, g) => t + (start >= first.get(g.id)!.start ? sent(g, p) : 0), 0);
    // Costs come off, so the line shows what's left, not all ever saved.
    const paidOut = goals.reduce((t, g) => t + fundCostsDue(g, start, end, !i), 0);
    balance += added - paidOut;
    out.push({ period: p, balance, added, paidOut });
  }
  const last = dates[dates.length - 1] ?? '';
  while (out.length > 2) {
    const { period, added, paidOut } = out[out.length - 1];
    if (added || paidOut || period!.start <= last) break;
    out.pop();
  }
  return out;
}
