import { periodContaining } from '../../engine/periods';
import { exactForFirstPlan, recordHistory } from '../../features/debts/logic/amounts';
import type { ISODate } from '../../core/dates';
import type { Budget, Cents, PaidPayment } from '../../core/types';
import type { Proposal } from './check/draft';

/**
 * An Afterpay screenshot's changes: each matched order's instalments replace the saved ones, orders paid
 * off and pieces joined into an order (`merged`) come off, and new orders are added. An instalment that
 * drops off in a pay that has started is kept as paid (`debt.paid`), so that pay's total doesn't change.
 */
export function applyAfterpay(b: Budget, p: Extract<Proposal, { kind: 'afterpay' }>, today: ISODate): void {
  const debt = (b.debts ?? []).find((d) => d.id === p.debtId);
  if (!debt) return;
  // Instalments dropped from a pay that has started stay on that pay's total (same idea as settleDue).
  const dropped: PaidPayment[] = [];
  const noteDropped = (plan: { id: string; name: string }, date: ISODate, amount: Cents) => {
    if (amount <= 0) return;
    const pay = periodContaining(date, b.settings);
    if (pay.start > today) return; // still in a future pay: leave it off until it's due
    if ((debt.paid ?? []).some((x) => x.date === date && x.amount === amount && (x.planId === plan.id || x.name === plan.name))) return;
    dropped.push({ date, amount, name: plan.name, planId: plan.id });
  };
  for (const u of p.updates) {
    const plan = debt.plans.find((x) => x.id === u.planId);
    if (!plan) continue;
    for (const old of plan.instalments ?? []) {
      const kept = u.instalments.find((i) => i.date === old.date);
      if (!kept) noteDropped(plan, old.date, old.amount);
      else if (kept.amount < old.amount) noteDropped(plan, old.date, old.amount - kept.amount);
    }
    // The screenshot's instalments replace the ones saved: never added on top.
    plan.instalments = u.instalments.map((i) => ({ ...i }));
    plan.remaining = u.instalments.reduce((t, i) => t + i.amount, 0);
    // The biggest of what it's shown or worked out to cost, what was saved, and what's left: an order joined
    // from a piece kept the piece's total ($0 of $50 paid), and a screenshot with no total mustn't lower it.
    plan.original = Math.max(u.original ?? 0, plan.original, plan.remaining);
    plan.asOf = today;
  }
  for (const id of p.paidOff) {
    const plan = debt.plans.find((x) => x.id === id);
    if (!plan) continue;
    for (const i of plan.instalments ?? []) noteDropped(plan, i.date, i.amount);
  }
  if (dropped.length) {
    debt.paid = [...(debt.paid ?? []), ...dropped].sort((a, b) => a.date.localeCompare(b.date)).slice(-300);
  }
  const gone = [...p.paidOff, ...(p.merged ?? [])];
  if (gone.length) debt.plans = debt.plans.filter((x) => !gone.includes(x.id));
  for (const np of p.newPlans) {
    if (debt.plans.some((x) => x.id === np.id)) continue;
    debt.plans.push(structuredClone(np));
    exactForFirstPlan(b, debt);
  }
  recordHistory(debt, today);
}
