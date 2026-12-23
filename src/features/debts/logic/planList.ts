import type { ISODate } from '../../../core/dates';
import type { Cents, DebtPlan } from '../../../core/types';
import { byDay } from '../../../core/order';
import { planAt } from './activity';
import type { PlanSchedule } from './schedule';

export interface PlanLine {
  plan: DebtPlan;
  /** The day it's next paid, how much, and which of its instalments that is ("2 of 4"). */
  date: ISODate; amount: Cents; label?: string;
  warning?: string;
}

/**
 * A debt's plans by the day each is next paid, soonest first (Gem's by when their interest-free time ends within a day),
 * then the ones with nothing left to pay. Looking at a later pay (`from`), each is as it will be then.
 */
export function planList(schedules: readonly PlanSchedule[], from: ISODate, today: ISODate, gem: boolean): { days: [ISODate, PlanLine[]][]; rest: DebtPlan[]; paid: Cents; total: Cents } {
  const shown = schedules.filter((s) => !s.synthetic)
    .map((s) => ({ ...s, plan: planAt(s.plan, s.payments, from > today ? from : today, today) }))
    .sort((a, b) => (gem ? (a.deadline ?? '').localeCompare(b.deadline ?? '') : 0));
  const lines: PlanLine[] = [], rest: DebtPlan[] = [];
  for (const { plan, payments, warning } of shown) {
    const next = plan.remaining > 0 ? payments.find((x) => x.date >= from) : undefined;
    if (next) lines.push({ plan, date: next.date, amount: next.amount, label: plan.instalments?.find((i) => i.date === next.date)?.label, warning });
    else rest.push(plan);
  }
  return {
    days: byDay(lines).sort(([a], [b]) => a.localeCompare(b)), rest,
    total: shown.reduce((t, x) => t + x.plan.original, 0),
    paid: shown.reduce((t, x) => t + Math.max(0, x.plan.original - x.plan.remaining), 0),
  };
}
