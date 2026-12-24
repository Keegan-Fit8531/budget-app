import type { ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Cents, GoalCost, SavingsGoal } from '../../../core/types';
import { paidShares } from './contributions';
import { leftOn, type CostCheck } from './goalcosts';

// ---------------------------------------------------------------------------------------------
// A goal's costs in the order you'd look for them (GoalCosts.tsx): what's still to pay by month, soonest first; then
// what has no day of its own; then what's paid, latest first. Every cost is there once.
// ---------------------------------------------------------------------------------------------

export interface PaidCost {
  cost: GoalCost;
  /** The day it was paid, or last spent on. */
  date?: ISODate;
  /** How it was paid, only when most of the others were paid some other way. */
  how?: string;
}
export interface CostDates {
  /** `key` is the month (`2027-01`), `left` what's still to pay in it. */
  months: { key: string; costs: (CostCheck & { date: ISODate })[]; left: Cents }[];
  undated: CostCheck[];
  done: PaidCost[];
}

/** `checks`: from `summariseCosts`, which has what's still to pay in the order it's due. */
export function costDates(goal: SavingsGoal, checks: readonly CostCheck[]): CostDates {
  const months = new Map<string, CostDates['months'][number]>();
  for (const c of checks) {
    const date = c.cost.due;
    if (!date) continue;
    const key = date.slice(0, 7), month = months.get(key) ?? { key, costs: [], left: 0 };
    month.costs.push({ ...c, date });
    month.left += leftOn(c.cost);
    months.set(key, month);
  }
  const done = (goal.costs ?? []).filter((c) => leftOn(c) === 0);
  const usual = mostly(done.map(paidHow));
  return {
    months: [...months.values()],
    undated: checks.filter((c) => !c.cost.due),
    done: done.map((cost) => ({ cost, date: paidDay(cost), how: paidHow(cost) === usual ? undefined : paidHow(cost) }))
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
  };
}

const paidDay = (c: GoalCost): ISODate | undefined => c.paidOn ?? c.spends?.map((x) => x.date).sort().pop();

/** Who paid a cost, with how much each when more than one did. */
function paidHow(c: GoalCost): string {
  if (!c.paidOutside) return 'from the fund';
  const shares = paidShares(c);
  return shares.length ? `by ${shares.length > 1 ? shares.map((x) => `${x.person} ${cash(x.amount)}`).join(' + ') : shares[0].person}` : 'not from the fund';
}

/** What more than half of them are, if there are a few. */
function mostly(all: string[]): string | undefined {
  return all.length > 1 ? all.find((x) => all.filter((y) => y === x).length > all.length / 2) : undefined;
}
