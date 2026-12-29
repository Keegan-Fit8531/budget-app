import { fmtShort, fmtWhen, monthName, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Budget, Cents, SavingsGoal } from '../../../core/types';
import { contributions, paidDirect, UNASSIGNED } from './contributions';
import { personColor, personLabel, tracksPeople } from './gifts';
import { expectedGifts, type GoalCostSummary } from './goalcosts';
import type { GoalForecast } from './savings';

// ---------------------------------------------------------------------------------------------
// What a goal's card says (GoalCard.tsx): how far along it is as a ring, one thing beside the balance, then two or three
// figures. Each is said once.
// ---------------------------------------------------------------------------------------------

/** `tone` is its value's beside the balance, and its note's on a tile. */
export interface GoalFigure { label: string; value: string; note?: string; tone?: 'pos' | 'neg' }
export interface GoalStanding {
  /** Beside the balance: what to know about this goal now. */
  main: GoalFigure;
  /** Under it: its target. (What costs come to is in their list.) */
  under?: string;
  tiles: GoalFigure[];
}

const whole = { whole: true };
/** What it's for: its target, or (with costs, like the wedding) what they come to. */
const aimOf = (g: SavingsGoal, c: GoalCostSummary | undefined) => g.target ?? c?.total;

/**
 * `c`: the goal's costs, when it has some (`summariseCosts`). `pay`: what the pay being viewed sends it, what it usually gets,
 * and whether it's one of the pays still to come by the goal's date (one after it, or already in the balance, needs nothing more).
 */
export function goalStanding(f: GoalForecast, c: GoalCostSummary | undefined, pay: { sends: Cents; usual: Cents; counts: boolean }, today: ISODate): GoalStanding {
  const g = f.goal, by = g.targetDate ? fmtWhen(g.targetDate, today) : '';
  const aim = aimOf(g, c);
  const projected: GoalFigure = { label: by ? 'By then' : 'In 12 pays', value: cash(f.projected, whole), note: 'projected' };
  const odd = pay.sends !== pay.usual && `usually ${cash(pay.usual, whole)}`;

  // Nothing to aim for: only what goes in, and what that comes to.
  if (!aim) return { main: { label: odd ? `This pay, ${odd}` : 'This pay', value: cash(pay.sends) }, under: f.projected !== g.balance ? `About ${cash(f.projected, whole)} in 12 pays` : undefined, tiles: [] };

  const left = c?.leftAtTarget;
  const short = left !== undefined ? -left : f.onTrack === false && g.target ? g.target - f.projected : 0;
  // What each pay has to send to make up what it's short.
  const needs = short > 0 && pay.counts ? (left !== undefined ? c?.neededPerPay : f.requiredPerPay) ?? 0 : 0;
  const main: GoalFigure = short > 0 ? { label: `Short by ${by}`, value: cash(short), tone: 'neg' }
    : left !== undefined ? { label: `Spare by ${by}`, value: cash(left), tone: 'pos' }
    : g.target && f.remaining === 0 ? { label: 'Goal', value: 'Reached', tone: 'pos' }
    : f.onTrack ? { label: `By ${by}`, value: 'On track', tone: 'pos' }
    : g.target && f.reachedBy ? { label: 'Reached about', value: `${monthName(f.reachedBy)} ${f.reachedBy.slice(0, 4)}` }
    : { ...projected, note: undefined };
  return {
    main,
    // (What it usually gets is on the tile, unless that says what it needs.)
    under: [g.target && `of ${cash(g.target, whole)}`, needs > pay.sends && odd && `${odd} a pay`].filter(Boolean).join(' · '),
    tiles: [
      ...(c ? [{ label: 'Still to pay', value: cash(c.toPay, whole), note: c.checks.length ? `${c.checks.length} cost${c.checks.length === 1 ? '' : 's'}` : 'all paid' }] : []),
      { label: 'This pay', value: cash(pay.sends, whole), ...(needs > pay.sends ? { note: `needs ${cash(needs, whole)}`, tone: 'neg' as const } : { note: odd || 'as usual' }) },
      ...(f.periodsLeft !== undefined ? [{ label: 'Pays left', value: String(f.periodsLeft), note: `to ${fmtShort(g.targetDate!)}` }] : []),
      ...(!c && main.label !== projected.label ? [projected] : []),
    ],
  };
}

/** The sum behind what a goal with costs is short by, or has spare: the last line is what the others come to. */
export function costSum(g: SavingsGoal, c: GoalCostSummary, today: ISODate): { label: string; amount: Cents }[] {
  if (!g.targetDate || !c.pays || c.leftAtTarget === undefined) return [];
  const { count, amount, last } = c.pays, others = (g.otherPerPay ?? 0) * count, expected = expectedGifts(g, g.targetDate);
  return [
    { label: 'Saved', amount: g.balance },
    ...(count ? [{ label: `${count === 1 ? '1 pay' : `${count} pays, the last`} on ${fmtWhen(last!, today)}`, amount: amount - others }] : []),
    ...(others ? [{ label: `Others, ${cash(g.otherPerPay!)} a pay`, amount: others }] : []),
    ...(expected ? [{ label: 'Expected from others', amount: expected }] : []),
    { label: 'Still to pay', amount: -c.toPay },
    { label: `${c.leftAtTarget < 0 ? 'Short' : 'Spare'} by ${fmtWhen(g.targetDate, today)}`, amount: c.leftAtTarget },
  ];
}

/** A ring's shares, and the words in its middle (`ui/Donut.tsx`). */
export interface GoalRing { slices: { label: string; value: Cents; color: string; person?: boolean }[]; big?: string; small: string }

/**
 * The ring beside its balance. The whole of it is what the goal is for: each person's share of what's been put in or paid, then
 * what's to go. A bill paid from the fund still counts, or paying one would look like going backwards.
 * With nothing to fill, it's all that's saved, so empty while there's none. `color`: its account's.
 */
export function goalRing(b: Budget, g: SavingsGoal, c: GoalCostSummary | undefined, color: string, today: ISODate): GoalRing {
  const aim = aimOf(g, c), paid = c?.paid ?? 0, covered = g.balance + paid;
  const people = !tracksPeople(b, g) ? [] : contributions(b, g, today).filter((p) => p.person !== UNASSIGNED)
    .map((p) => ({ label: personLabel(p.person), value: Math.max(0, p.total) + p.direct, color: personColor(g, p.person), person: true }));
  // What isn't down to anyone: some of the balance, and what bills took from the fund (their totals can have some of that in them).
  const direct = paidDirect(g), theirs = people.reduce((t, p) => t + p.value, 0) - direct, loose = Math.max(0, g.balance - theirs), spent = covered - direct - theirs - loose;
  const slices = [
    ...(people.length ? [...people, { label: 'Not assigned', value: loose, color: 'var(--muted)' }, { label: spent === paid - direct ? 'Paid from the fund' : 'Paid, not assigned', value: spent, color: 'var(--muted)' }]
      : [{ label: 'Saved', value: g.balance, color }, { label: 'Paid', value: paid, color: 'var(--muted)' }]),
    { label: 'To go', value: aim ? aim - covered : 0, color: 'var(--soft)' },
  ].filter((x) => x.value > 0);
  if (aim) return { slices, big: `${Math.round(Math.min(1, covered / aim) * 100)}%`, small: paid ? 'covered' : 'saved' };
  const gave = people.filter((p) => p.value > 0).length;
  return gave > 1 ? { slices, big: String(gave), small: 'people' } : { slices, small: 'no target' };
}
