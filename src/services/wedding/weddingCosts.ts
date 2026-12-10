import type { ISODate } from '../../core/dates';
import type { Budget, Cents, GoalCost, SavingsGoal } from '../../core/types';
import { changeSaved, costCategories, savedToday, spentOn } from '../../features/savings/logic/goalcosts';
import { addPerson, peopleOf } from '../../features/savings/logic/contributions';
import { isKiwiSaver } from '../../features/savings/logic/kiwisaver';
import type { WeddingAck } from './weddingConfig';

// The wedding planner's budget is a savings goal's costs. This app owns the money: a change made in the
// planner waits there until this app makes it, by the same rules as the cost pop-up (features/savings/CostModal.tsx).

/** How a cost was paid, as the planner says it: not yet, from the goal's fund, or with other money. */
export type Pay = 'no' | 'fund' | 'outside';

/** What the planner changed: only the fields it changed. Null clears one (a due date). */
export interface WeddingFields {
  name?: string;
  amount?: Cents;
  category?: string;
  due?: ISODate | null;
  pay?: Pay;
  /** Who paid, when paid with other money. Empty keeps who paid as it was (a cost split between people). */
  paidBy?: string | null;
  paidOn?: ISODate | null;
}

/** A change waiting in the planner. `at` is that version of it: one changed again since gets a new one. */
export interface WeddingOp { id: string; op: 'add' | 'edit' | 'delete'; fields: WeddingFields; at: string }

const isDate = (v: unknown): v is ISODate => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const MAX_AMOUNT = 100_000_000; // $1,000,000: anything more is a typing slip

export interface Checked {
  /** The changes to make (each checked: a new cost has a name and an amount). */
  make: WeddingOp[];
  /** The changes dealt with (made, or nothing to do: an edit of a cost deleted here), to report back. */
  acks: WeddingAck[];
  /** What it did, for a note ("added Cake"). */
  done: string[];
  /** Changes that can't be made as they are: they stay waiting in the planner until they're fixed there. */
  problems: string[];
}

/** Which of the planner's changes can be made to the goal. Pure: `applyChanges` makes them. */
export function checkChanges(goal: SavingsGoal, ops: WeddingOp[]): Checked {
  const out: Checked = { make: [], acks: [], done: [], problems: [] };
  for (const op of ops) {
    const cost = (goal.costs ?? []).find((c) => c.id === op.id);
    // An empty name keeps the one it had.
    const name = text(op.fields.name, 80) || cost?.name || '';
    if (op.op === 'delete' || (op.op === 'edit' && !cost)) {
      // Gone already: nothing to do (an edit of a cost deleted here: deleted wins).
      if (cost) { out.make.push(op); out.done.push(`removed ${name}`); }
      out.acks.push({ id: op.id, at: op.at });
      continue;
    }
    const amount = op.fields.amount ?? cost?.amount;
    if (!name) { out.problems.push('A new cost has no name.'); continue; }
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) {
      out.problems.push(`${name} needs an amount over $0.`);
      continue;
    }
    out.make.push(op);
    out.acks.push({ id: op.id, at: op.at });
    out.done.push(`${cost ? 'changed' : 'added'} ${name}`);
  }
  return out;
}

const payOf = (c?: GoalCost): Pay => (c?.paid ? (c.paidOutside ? 'outside' : 'fund') : 'no');

/** Make the planner's changes (from `checkChanges`) to the goal's costs, as the cost pop-up would. */
export function applyChanges(b: Budget, goalId: string, ops: WeddingOp[], today: ISODate): void {
  const g = (b.savings ?? []).find((x) => x.id === goalId);
  if (!g) return;
  g.costs = g.costs ?? [];
  for (const op of ops) {
    const existing = g.costs.find((c) => c.id === op.id);
    if (op.op === 'delete') {
      // As the pop-up's Delete: the cost goes, and the saved balance stays as it is.
      if (existing) g.costs = g.costs.filter((c) => c.id !== op.id);
      continue;
    }
    if (op.op === 'edit' && !existing) continue;
    const f = op.fields;
    const name = text(f.name, 80) || existing?.name;
    const amount = f.amount ?? existing?.amount;
    if (!name || typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) continue;
    const category = text(f.category, 40) || existing?.category || 'Other';
    if (!costCategories(b).includes(category)) b.costCategories = [...costCategories(b), category];
    const pay = f.pay && ['no', 'fund', 'outside'].includes(f.pay) ? f.pay : payOf(existing);
    // Only paying from the fund changes the saved balance (and only what's left after spends from it).
    const spent = existing ? spentOn(existing) : 0;
    const fromFundBefore = payOf(existing) === 'fund' ? Math.max(0, existing!.amount - spent) : 0;
    const fromFundNow = pay === 'fund' ? Math.max(0, amount - spent) : 0;
    if (fromFundBefore !== fromFundNow) changeSaved(b, g, fromFundBefore - fromFundNow, today);
    // Who paid, with other money: the one named, else as it was.
    const person = text(f.paidBy, 40);
    const keep = pay === 'outside' && payOf(existing) === 'outside' && !person;
    if (pay === 'outside' && person) addPerson(g, person);
    const due = 'due' in f ? (isDate(f.due) ? f.due : undefined) : existing?.due;
    const paidOn = 'paidOn' in f ? (isDate(f.paidOn) ? f.paidOn : undefined) : existing?.paidOn;
    const next: GoalCost = {
      ...existing, id: op.id, name, amount, category,
      due: pay === 'no' ? due : undefined,
      paid: pay !== 'no' || undefined,
      paidOutside: pay === 'outside' || undefined,
      paidBy: keep ? existing?.paidBy : pay === 'outside' && person ? person : undefined,
      paidSplit: keep ? existing?.paidSplit : undefined,
      paidOn: pay !== 'no' ? paidOn ?? today : undefined,
    };
    const i = g.costs.findIndex((c) => c.id === op.id);
    if (i >= 0) g.costs[i] = next; else g.costs.push(next);
  }
}

/** One cost as the planner keeps it (amounts in cents; `spent`: spent on it from the fund so far). */
export interface CopiedCost {
  id: string; name: string; amount: Cents; category: string; due?: ISODate;
  paid: boolean; paidOutside: boolean; paidBy?: string; paidSplit?: { person: string; amount: Cents }[]; paidOn?: ISODate; spent: Cents;
}

/** What the planner is sent: the goal's costs in order, the fund, its people and the cost categories. */
export interface WeddingCopy {
  costs: CopiedCost[];
  goal: { name: string; saved: Cents; target?: Cents; targetDate?: ISODate };
  people: string[];
  categories: string[];
}

/** The planner's ids are letters, digits, - and _ (up to 40): a cost with any other id stays out. */
const PLANNER_ID = /^[\w-]{1,40}$/;

export function weddingCopy(b: Budget, goal: SavingsGoal, today: ISODate): WeddingCopy {
  return {
    costs: (goal.costs ?? []).filter((c) => PLANNER_ID.test(c.id)).map((c) => ({
      id: c.id, name: c.name, amount: c.amount, category: c.category || 'Other',
      ...(c.due ? { due: c.due } : {}),
      paid: !!c.paid, paidOutside: !!c.paidOutside,
      ...(c.paidBy ? { paidBy: c.paidBy } : {}),
      ...(c.paidSplit?.length ? { paidSplit: c.paidSplit.map((x) => ({ person: x.person, amount: x.amount })) } : {}),
      ...(c.paidOn ? { paidOn: c.paidOn } : {}),
      spent: spentOn(c),
    })),
    goal: {
      name: goal.name, saved: savedToday(b, goal, today),
      ...(goal.target ? { target: goal.target } : {}),
      ...(goal.targetDate ? { targetDate: goal.targetDate } : {}),
    },
    people: peopleOf(goal),
    categories: costCategories(b),
  };
}

/** A short fingerprint of a copy, so one that hasn't changed isn't sent again. */
export function fingerprint(copy: WeddingCopy): string {
  const s = JSON.stringify(copy);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${s.length}.${(h >>> 0).toString(36)}`;
}

/** The goals the planner can keep in step with (not KiwiSaver), and the one that looks like the wedding's. */
export function weddingGoals(b: Budget): SavingsGoal[] {
  return (b.savings ?? []).filter((g) => !isKiwiSaver(g));
}
export function guessWeddingGoal(b: Budget): string | undefined {
  const goals = weddingGoals(b);
  return (goals.find((g) => /wedding/i.test(g.name)) ?? (goals.length === 1 ? goals[0] : undefined))?.id;
}
