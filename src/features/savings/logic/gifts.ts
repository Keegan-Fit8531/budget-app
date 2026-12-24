// ---------------------------------------------------------------------------------------------
// Money in and out of a savings goal, and who it was from: saving an entry (received money moves the
// saved balance), and people's names and colours.
// ---------------------------------------------------------------------------------------------
import { colorAt } from '../../../core/colors';
import { addPerson, contributions, ME, peopleOf, UNASSIGNED } from './contributions';
import { todayISO, type ISODate } from '../../../core/dates';
import { changeSaved } from './goalcosts';
import type { Budget, GoalGift, SavingsGoal } from '../../../core/types';

/** "+ New person…" in a list of people; the name typed for them follows it ("__newMum"). */
export const NEW_PERSON = '__new';
export const signed = (x?: GoalGift) => (!x || !x.received ? 0 : x.out ? -x.amount : x.amount);

/** Add or change money in/out; received money goes straight into (or out of) the saved balance (`changeSaved`). */
export function saveGift(b: Budget, goalId: string, next: GoalGift, previous?: GoalGift, today: ISODate = todayISO()) {
  const g = (b.savings ?? []).find((x) => x.id === goalId);
  if (!g) return;
  const diff = signed(next) - signed(previous);
  if (diff) changeSaved(b, g, diff, today);
  if (next.person && next.person !== UNASSIGNED) addPerson(g, next.person);
  g.gifts = g.gifts ?? [];
  const i = g.gifts.findIndex((x) => x.id === next.id);
  if (i >= 0) g.gifts[i] = next; else g.gifts.push(next);
}

export const personLabel = (p: string) => (p === ME ? 'Me' : p);
/** Their colour in the goal's ring, and by their name. */
export const personColor = (goal: SavingsGoal, p: string) => colorAt(peopleOf(goal).indexOf(p));

/** True when a goal tracks who puts money in (more than just you). */
export function tracksPeople(budget: Budget, goal: SavingsGoal): boolean {
  // Once a goal has a people list (e.g. the wedding), keep showing it, even if it's down to just you.
  return (goal.people?.length ?? 0) > 0 || contributions(budget, goal).some((p) => p.person !== ME && p.total !== 0);
}
