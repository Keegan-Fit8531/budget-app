import { fmtShort, type ISODate } from '../../../core/dates';
import { cash } from '../../../core/money';
import type { Cents, DebtPlan } from '../../../core/types';
import { byDay } from '../../../core/order';
import { planAt, planProgress } from './activity';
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

/**
 * One plan in words, for its pop-up: how far along it is ("$759 of $1,500 paid, 3 of 7 months left"), and what's to pay
 * from the pay starting `from` ("3 payments, next $347 on 21 Jan. Paid off by 21 Mar 2027, before interest-free ends …").
 */
export function planSays(s: PlanSchedule, from: ISODate, today: ISODate, gem: boolean): { done: string; toPay: string } {
  const { paid, total, months, monthsLeft } = planProgress(s.plan, today, s.deadline, gem);
  const left = s.payments.filter((x) => x.date >= from), [next] = left;
  const free = s.plan.type === 'afterpay' ? undefined : s.deadline, inTime = !!free && !!s.paidOffBy && s.paidOffBy <= free;
  const day = (d: ISODate) => `${fmtShort(d)} ${d.slice(0, 4)}`;
  return {
    done: `${cash(paid)} of ${cash(total)} paid${months ? `, ${monthsLeft} of ${months} months left` : ''}`,
    toPay: !next ? (s.warning ? '' : 'Nothing left to pay.') : `${[
      `${left.length} payment${left.length === 1 ? '' : 's'}, next ${cash(next.amount)} on ${fmtShort(next.date)}`,
      s.paidOffBy && `Paid off by ${day(s.paidOffBy)}${inTime ? `, before interest-free ends ${day(free)}` : ''}`,
      free && !inTime && `Interest-free ends ${day(free)}`,
      s.interest && `About ${cash(s.interest)} interest`,
    ].filter(Boolean).join('. ')}.`,
  };
}
