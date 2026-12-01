import { convert, type View } from '../../../engine/frequency';
import { planFor, plannedAverage, sendsTotal, splitShown, type AccountPlan } from '../../../engine/plan';
import type { Period } from '../../../engine/periods';
import { cash } from '../../../core/money';
import type { Account, Budget, Group, RuleBucket } from '../../../core/types';

/** Insights' views: the Planner's (state/period.tsx → ViewMode). */
export type SplitMode = 'period' | 'week' | 'fortnight' | 'month' | 'year';

export const BUCKETS: { k: RuleBucket; label: string }[] = [
  { k: 'needs', label: 'Needs' },
  { k: 'wants', label: 'Wants' },
  { k: 'savings', label: 'Savings and debt' },
];

export interface AccountShare { account: Account; amount: number }
export interface GroupShare { group: Group; amount: number; members: AccountShare[] }
export interface BucketShare { k: RuleBucket; label: string; amount: number; pct: number; target: number }

export interface PaySplit {
  /** Pay in the view: this pay, per week or fortnight of it, or the next 12 pays per month or year. */
  pay: number;
  /** "this pay", "a week" … for sentences. */
  per: string;
  perAccount: AccountShare[];
  byGroup: GroupShare[];
  byBucket: BucketShare[];
  /** One line per rule bucket more than 3 points off its target. */
  tips: string[];
}

/**
 * Where pay goes in Insights' view: by account (the pay account gets what's left), by group, and by the
 * budgeting rule's buckets. A debt held in another account (Gem in Misc bills) is counted once, as on the Planner.
 */
export function paySplit(budget: Budget, period: Period, mode: SplitMode): PaySplit {
  const { settings, accounts, groups } = budget;
  const plan = planFor(budget, period);
  const perPeriod = mode === 'period' || mode === 'week' || mode === 'fortnight';
  const scale = (c: number) => (mode === 'week' ? Math.round((c * 7) / period.days) : mode === 'fortnight' ? Math.round((c * 14) / period.days)
    : mode === 'period' ? c : convert(c, 'monthly', mode as View));
  const pay = scale(plan.pay);
  const each = new Map(plan.accounts.map((x) => [x.account.id, scale(perPeriod ? x.funded : plannedAverage(budget, x.account.id).sent)]));
  const sentOf = (x: AccountPlan) => each.get(x.account.id) ?? 0;
  const sent = splitShown(budget, plan.accounts, sentOf);
  const leftover = pay - sendsTotal(budget, plan.accounts, sentOf);
  const per = mode === 'period' ? 'this pay' : mode === 'week' ? 'a week' : mode === 'fortnight' ? 'a fortnight' : mode === 'month' ? 'a month' : 'a year';
  const perAccount = accounts.filter((a) => !a.archived).map((a) => ({
    account: a,
    amount: a.id === settings.payAccountId ? Math.max(0, leftover) : sent.get(a.id) ?? 0,
  })).filter((x) => x.amount > 0);
  const byGroup = groups.map((g) => {
    const members = perAccount.filter((x) => x.account.groupId === g.id);
    return { group: g, amount: members.reduce((s, x) => s + x.amount, 0), members };
  });
  const byBucket = BUCKETS.map((b) => {
    const amount = byGroup.filter((g) => g.group.bucket === b.k).reduce((s, g) => s + g.amount, 0);
    return { ...b, amount, pct: pay ? (amount / pay) * 100 : 0, target: settings.rule[b.k] };
  });

  const tips: string[] = [];
  // Nothing to compare until there's a pay to share out.
  for (const b of pay > 0 ? byBucket : []) {
    const diff = b.amount - (pay * b.target) / 100;
    if (Math.abs(b.pct - b.target) < 3) continue;
    const top = perAccount
      .filter((x) => groups.find((g) => g.id === x.account.groupId)?.bucket === b.k)
      .sort((x, y) => y.amount - x.amount)[0];
    if (diff > 0) {
      tips.push(`${b.label} is ${Math.round(b.pct - b.target)} points over the ${b.target}% target (${cash(diff, { whole: true })} ${per}).${top ? ` The biggest part is ${top.account.name} at ${cash(top.amount, { whole: true })}.` : ''}`);
    } else {
      tips.push(`${b.label} is under the ${b.target}% target by ${cash(-diff, { whole: true })} ${per}.`);
    }
  }
  return { pay, per, perAccount, byGroup, byBucket, tips };
}
