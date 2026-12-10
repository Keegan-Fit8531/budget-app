import { addDays, diffDays, fmtShort, type ISODate } from '../../../../core/dates';
import { cash } from '../../../../core/money';
import type { Budget, Cents, DebtPlan } from '../../../../core/types';
import { movedOnPlan, PLAN_MIN, planForPurchase, refitPlans, tidy } from './cardPlans';
import { gemPlanEnds, gemPlanType } from './gem';

// ---------------------------------------------------------------------------------------------
// Plan check: big Gem purchases the bank can't say the plan of. A $250+ purchase Gem moves onto a 6-month
// plan shows a plan transfer (`cardPlans.ts`); one posted without one (a special deal of 12–60 months, or an
// older 6-month one) is asked about once: how long its plan is. Each answer sets up (or corrects) its plan,
// and can be undone. One still pending isn't asked: Gem moves it once it posts, and until then it's on its
// month's 6-month plan (`cardPlans.ts` → `awaitingPurchases`).
// ---------------------------------------------------------------------------------------------

/** Purchases older than this aren't asked about: any plan on them has finished. */
const LOOK_BACK_DAYS = 2 * 365;
/** Gem moves a purchase onto a 6-month plan within a few days of it posting: don't ask before then. */
const POSTED_WAIT = 4;

export interface PlanQuestion {
  key: string; debtId: string; debtName: string;
  date: ISODate; amount: Cents; name: string;
  /** The plan already here for it, if any (e.g. set up from a screenshot). */
  plan?: DebtPlan;
}

const keyOf = (date: ISODate, amount: Cents) => `${date}|${amount}`;
const TRANSFER = /plan transfer/i;

const planFor = planForPurchase;

/** Big Gem purchases posted with no plan transfer that aren't answered and aren't already a special deal here. */
export function planQuestions(b: Budget, today: ISODate): PlanQuestion[] {
  const out: PlanQuestion[] = [];
  for (const debt of b.debts ?? []) {
    if (debt.rules !== 'gem') continue;
    for (const t of (debt.transactions ?? []).filter((x) => diffDays(x.date, today) >= POSTED_WAIT)) {
      const amount = -t.amount;
      if (amount < PLAN_MIN || TRANSFER.test(t.description) || t.date < addDays(today, -LOOK_BACK_DAYS) || movedOnPlan(debt, t)) continue;
      const key = keyOf(t.date, amount);
      if (debt.planAnswers?.[key]) continue;
      const plan = planFor(debt, t.date, amount);
      // Already set up as a special deal (12 months or more): nothing to ask.
      if (plan && (plan.months ?? 0) > 6) continue;
      out.push({ key, debtId: debt.id, debtName: debt.name, date: t.date, amount, name: tidy(t.description), ...(plan ? { plan } : {}) });
    }
  }
  return out.sort((x, y) => y.date.localeCompare(x.date));
}

/**
 * Save an answer: the purchase's plan becomes `months` long (Gem: 6 interest-free, 12+ equal payments), or
 * (0) it has no plan here. What's left on it isn't asked: it's worked out from the card's balance with the
 * other plans (`cardPlans.ts` → `refitPlans`), so a plan Gem has had paid off comes out paid off. The plan
 * as it was is kept for Undo.
 */
export function answerPlan(b: Budget, q: PlanQuestion, months: number, today: ISODate): void {
  const debt = (b.debts ?? []).find((d) => d.id === q.debtId);
  if (!debt) return;
  const plan = planFor(debt, q.date, q.amount);
  debt.planAnswers = { ...(debt.planAnswers ?? {}), [q.key]: { months, was: plan ? structuredClone(plan) : null, on: today } };
  const ends = gemPlanEnds(q.date, months);
  if (months <= 0 || ends <= today) debt.plans = debt.plans.filter((p) => p !== plan);
  else if (plan) Object.assign(plan, { type: gemPlanType(months), months, ends, asOf: today });
  else debt.plans.push({ id: `ask-${q.date}-${q.amount}`, name: q.name, type: gemPlanType(months), months, original: q.amount, remaining: q.amount, asOf: today, purchaseDate: q.date, ends });
  refitPlans(debt, today);
}

export interface PlanAnswer { key: string; debtId: string; title: string }

/** Answers that can be undone, newest first. */
export function planAnswers(b: Budget): PlanAnswer[] {
  return (b.debts ?? []).flatMap((d) => Object.entries(d.planAnswers ?? {}).map(([key, a]) => {
    const [date, amount] = key.split('|');
    const plan = planFor(d, date, Number(amount));
    const what = !a.months ? 'not on a plan' : `${a.months} months, ${plan ? `${cash(plan.remaining)} left` : 'paid off'}`;
    return { key, debtId: d.id, on: a.on, title: `${cash(Number(amount))} on ${fmtShort(date)} ${date.slice(0, 4)}: ${what}` };
  })).sort((x, y) => y.on.localeCompare(x.on)).map(({ key, debtId, title }) => ({ key, debtId, title }));
}

/** Undo an answer: the plan goes back to how it was (or goes, if the answer made it), and it's asked again. */
export function undoPlanAnswer(b: Budget, debtId: string, key: string, today: ISODate): void {
  const debt = (b.debts ?? []).find((d) => d.id === debtId);
  const a = debt?.planAnswers?.[key];
  if (!debt || !a) return;
  const [date, amount] = key.split('|');
  const now = planFor(debt, date, Number(amount));
  debt.plans = debt.plans.filter((p) => p !== now);
  if (a.was) debt.plans.push(structuredClone(a.was));
  debt.planAnswers = Object.fromEntries(Object.entries(debt.planAnswers ?? {}).filter(([k]) => k !== key));
  refitPlans(debt, today);
}
