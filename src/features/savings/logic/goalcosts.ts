import { todayISO, type ISODate } from '../../../core/dates';
import { fundedIn } from '../../../engine/plan';
import { shiftPeriod } from '../../../engine/periods';
import { firstPayToCome } from './savings';
import type { Budget, Cents, GoalCost, SavingsGoal } from '../../../core/types';

export const DEFAULT_COST_CATEGORIES = ['Venue and hire', 'Suppliers', 'Food and drink', 'Attire'];

/** The earlier, narrower categories and the broad group each now belongs to. */
const OLD_TO_GROUP: Record<string, string> = {
  'Venue': 'Venue and hire', 'Hire': 'Venue and hire', 'Flowers and decor': 'Venue and hire', 'Decor': 'Venue and hire',
  'Photos and video': 'Suppliers', 'Music': 'Suppliers', 'Celebrant': 'Suppliers',
  'Rings': 'Attire',
};

/**
 * Tidy costs into a few broad groups (Venue and hire, Suppliers, Food and drink, Attire).
 * Categories you made yourself that don't map are kept.
 */
export function groupCostCategories(b: Budget): void {
  for (const g of b.savings ?? []) for (const c of g.costs ?? []) if (c.category && OLD_TO_GROUP[c.category]) c.category = OLD_TO_GROUP[c.category];
  const used = new Set((b.savings ?? []).flatMap((g) => (g.costs ?? []).map((c) => c.category).filter(Boolean) as string[]));
  const custom = (b.costCategories ?? []).filter((c) => !OLD_TO_GROUP[c] && !DEFAULT_COST_CATEGORIES.includes(c) && !['Honeymoon', 'Other'].includes(c));
  const leftovers = [...used].filter((c) => !DEFAULT_COST_CATEGORIES.includes(c) && !custom.includes(c));
  b.costCategories = [...DEFAULT_COST_CATEGORIES, ...custom, ...leftovers];
}

/** Spent on a cost so far. */
export function spentOn(c: GoalCost): Cents {
  return (c.spends ?? []).reduce((t, x) => t + x.amount, 0);
}

/** What a cost comes to: its amount, or what's been spent on it when that's more. */
export const costTotal = (c: GoalCost): Cents => Math.max(c.amount, spentOn(c));

/** Still to pay on a cost: nothing if it's marked paid, else its amount minus what's been spent. */
export function leftOn(c: GoalCost): Cents {
  return c.paid ? 0 : Math.max(0, c.amount - spentOn(c));
}

/**
 * What a goal's fund still has to pay out between two days (the Savings projection takes it off): costs not
 * paid outside the fund, by their due date or else the goal's target date. `overdue`: those dated earlier too.
 */
export function fundCostsDue(goal: SavingsGoal, from: ISODate, to: ISODate, overdue = false): Cents {
  return (goal.costs ?? []).filter((c) => !c.paidOutside).reduce((t, c) => {
    const by = c.due ?? goal.targetDate;
    return by && by <= to && (overdue || by >= from) ? t + leftOn(c) : t;
  }, 0);
}

export interface CostCheck {
  cost: GoalCost;
  /** Date it's checked against: its due date, or the goal's target date. */
  by?: ISODate;
  /** Projected fund on that date, after earlier costs come out. */
  available: Cents;
  covered: boolean;
  /** How much of this cost the fund can't cover (at most the cost itself). */
  short: Cents;
}

export interface GoalCostSummary {
  total: Cents;
  paid: Cents;
  toPay: Cents;
  /** Projected saved by the target date (before paying the remaining costs). */
  byTarget?: Cents;
  /** The pays counted in it: how many, what they send (others' share too), and the day of the last. */
  pays?: { count: number; amount: Cents; last?: ISODate };
  /** byTarget − toPay. */
  leftAtTarget?: Cents;
  checks: CostCheck[];
  /** Steady amount each pay that covers every cost by its date. */
  neededPerPay?: Cents;
}

/** One category of a goal's costs, as the page lists them. */
export interface CostGroup {
  cat: string;
  /** Still to pay, with whether the fund will cover each. */
  open: CostCheck[];
  done: GoalCost[];
  total: Cents;
  left: Cents;
  short: Cents;
  undated: boolean;
}

/**
 * Projected fund at the end of `date`: the saved balance plus each pay since it was last updated, up to
 * then. (The pay the balance was updated in has already happened, so what it sent is in the balance:
 * same as savings.ts. A payday that has passed since then isn't in it yet, so it's still added.)
 */
export function projectedAt(b: Budget, goal: SavingsGoal, date: ISODate, today: ISODate): { amount: Cents; pays: number } {
  return fundAt(b, goal, today)(date);
}

/**
 * `projectedAt` for many dates: each pay's send is worked out once, however many dates are asked for
 * (a goal's costs ask for one date each).
 */
function fundAt(b: Budget, goal: SavingsGoal, today: ISODate): (date: ISODate) => { amount: Cents; pays: number } {
  const sends: { start: ISODate; amount: Cents }[] = [];
  let next = firstPayToCome(b, goal, today);
  return (date) => {
    while (sends.length < 400 && next.start <= date) {
      sends.push({ start: next.start, amount: fundedIn(b, goal.accountId, next, today) + (goal.otherPerPay ?? 0) });
      next = shiftPeriod(next, 1, b.settings);
    }
    // Expected gifts (not yet in the balance) count from their date.
    let amount = goal.balance + expectedGifts(goal, date);
    let pays = 0;
    for (const x of sends) {
      if (x.start > date) break;
      amount += x.amount;
      pays++;
    }
    return { amount, pays };
  };
}

/** Money expected (not yet received) for a goal on or before `date`. */
export function expectedGifts(goal: SavingsGoal, date: ISODate): Cents {
  return (goal.gifts ?? []).filter((x) => !x.received && x.date <= date).reduce((t, x) => t + x.amount, 0);
}

/** What's in a goal's fund today: the saved balance plus each payday since it was last updated (not money still expected). */
export function savedToday(b: Budget, goal: SavingsGoal, today: ISODate): Cents {
  return projectedAt(b, goal, today, today).amount - expectedGifts(goal, today);
}

/**
 * Put money into a goal's fund today, or take it out (negative). The saved balance is as at the day it was
 * last updated, and every payday since is added on top, so it's brought up to today first: moving its date
 * to today without them would drop those paydays from the fund.
 */
export function changeSaved(b: Budget, goal: SavingsGoal, amount: Cents, today: ISODate): void {
  goal.balance = Math.max(0, savedToday(b, goal, today) + amount);
  goal.asOf = today;
}

export function summariseCosts(b: Budget, goal: SavingsGoal, today: ISODate): GoalCostSummary {
  const costs = goal.costs ?? [];
  const total = costs.reduce((t, c) => t + costTotal(c), 0);
  const toPay = costs.reduce((t, c) => t + leftOn(c), 0);
  const paid = total - toPay;
  const unpaid = costs.filter((c) => leftOn(c) > 0)
    .map((c) => ({ c, by: c.due ?? goal.targetDate, left: leftOn(c) }))
    .sort((x, y) => (x.by ?? '9999').localeCompare(y.by ?? '9999'));

  const fund = fundAt(b, goal, today);
  let spent = 0;
  const checks: CostCheck[] = unpaid.map(({ c, by, left }) => {
    const at = by ? fund(by).amount : goal.balance;
    spent += left;
    const available = at - (spent - left);
    return { cost: c, by, available, covered: at >= spent, short: Math.min(left, Math.max(0, spent - at)) }; // this cost's own uncovered part
  });

  // Steady per-pay amount so every cost is covered by its date.
  let neededPerPay: Cents | undefined;
  let cum = 0;
  for (const { by, left } of unpaid) {
    cum += left;
    if (!by) continue;
    const pays = fund(by).pays;
    const need = cum - goal.balance - expectedGifts(goal, by) - (goal.otherPerPay ?? 0) * pays;
    const per = pays > 0 ? Math.ceil(need / pays) : need;
    neededPerPay = Math.max(neededPerPay ?? 0, per, 0);
  }

  if (!goal.targetDate) return { total, paid, toPay, checks, neededPerPay };
  const { amount: byTarget, pays: count } = fund(goal.targetDate);
  return {
    total, paid, toPay, checks, neededPerPay, byTarget, leftAtTarget: byTarget - toPay,
    pays: {
      count, amount: byTarget - goal.balance - expectedGifts(goal, goal.targetDate),
      last: count ? shiftPeriod(firstPayToCome(b, goal, today), count - 1, b.settings).start : undefined,
    },
  };
}

/** A goal's costs by category, in the list's order (`checks`: from `summariseCosts`). Their totals add up to its total. */
export function costGroups(b: Budget, goal: SavingsGoal, checks: CostCheck[]): CostGroup[] {
  const cats = costCategories(b);
  return cats.map((cat) => {
    const inCat = (c: GoalCost) => (c.category ?? cats[0]) === cat;
    const costs = (goal.costs ?? []).filter(inCat), open = checks.filter((c) => inCat(c.cost));
    return {
      cat, open,
      done: costs.filter((c) => leftOn(c) === 0),
      total: costs.reduce((t, c) => t + costTotal(c), 0),
      left: costs.reduce((t, c) => t + leftOn(c), 0),
      short: open.reduce((t, c) => t + (c.by && !c.covered ? c.short : 0), 0),
      undated: open.some((c) => !c.by),
    };
  }).filter((g) => g.open.length + g.done.length > 0);
}

/** Spend money from a goal on a cost (existing, or a new one). Takes it off the saved balance (`changeSaved`). */
export function spendFromGoal(b: Budget, goal: SavingsGoal, spend: { id: string; amount: Cents; date: ISODate; note?: string },
  target: { costId: string } | { newCost: { id: string; name: string; category: string } }, today: ISODate = todayISO()): void {
  goal.costs = goal.costs ?? [];
  let cost = 'costId' in target ? goal.costs.find((c) => c.id === target.costId) : undefined;
  if (!cost && 'newCost' in target) {
    // Something not budgeted for: add it as a cost of exactly what was spent.
    cost = { ...target.newCost, amount: spend.amount };
    goal.costs.push(cost);
  }
  if (!cost) return;
  cost.spends = [...(cost.spends ?? []), spend];
  changeSaved(b, goal, -spend.amount, today);
}

/** Undo a spend. `putBack` (the default) returns the money to the saved balance; false leaves the balance as it is. */
export function removeSpend(b: Budget, goal: SavingsGoal, costId: string, spendId: string, putBack = true, today: ISODate = todayISO()): void {
  const cost = goal.costs?.find((c) => c.id === costId);
  const s = cost?.spends?.find((x) => x.id === spendId);
  if (!cost || !s) return;
  cost.spends = cost.spends!.filter((x) => x.id !== spendId);
  if (putBack) changeSaved(b, goal, s.amount, today);
}

/** Your cost categories, plus any still used by a cost but no longer in the list. */
export function costCategories(b: Budget): string[] {
  const list = b.costCategories?.length ? [...b.costCategories] : [...DEFAULT_COST_CATEGORIES];
  for (const g of b.savings ?? []) for (const c of g.costs ?? []) if (c.category && !list.includes(c.category)) list.push(c.category);
  return list;
}

/** Rename a category everywhere it's used. */
export function renameCostCategory(b: Budget, from: string, to: string): void {
  b.costCategories = costCategories(b).map((c) => (c === from ? to : c)).filter((c, i, a) => a.indexOf(c) === i);
  for (const g of b.savings ?? []) for (const c of g.costs ?? []) if (c.category === from) c.category = to;
}

/** Remove a category; its costs move to `moveTo`. */
export function removeCostCategory(b: Budget, name: string, moveTo: string): void {
  b.costCategories = costCategories(b).filter((c) => c !== name);
  if (!b.costCategories.includes(moveTo)) b.costCategories.push(moveTo);
  for (const g of b.savings ?? []) for (const c of g.costs ?? []) if (c.category === name) c.category = moveTo;
}
