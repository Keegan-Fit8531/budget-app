import { BarList } from '../../ui/BarList';
import { SpendingCard } from './SpendingCard';
import { MonthlyInsights } from './MonthlyInsights';
import { RuleCard } from './RuleCard';
import { paySplit } from './logic/split';
import { planFor } from '../../engine/plan';
import { PayNav, useViewPeriod, ViewModes } from '../../state/period';
import { cash } from '../../core/money';
import { useBudget } from '../../state/store';

export function InsightsPage() {
  const { budget } = useBudget();
  // Same views as the Planner: this pay, this pay per week / fortnight, or the next 12 pays averaged
  // per month / added up for the year.
  const { period, mode } = useViewPeriod();
  const plan = planFor(budget, period);
  const split = paySplit(budget, period, mode);
  const perPeriod = mode === 'period' || mode === 'week' || mode === 'fortnight';
  const accountSlices = split.perAccount.map((x) => ({ label: x.account.name, value: x.amount, color: x.account.color }));

  return (
    <>
      <PayNav title="Insights"><ViewModes /></PayNav>
      {mode !== 'period' && (
        <p className="note" style={{ marginTop: -8 }}>
          {perPeriod ? `This pay's ${cash(plan.pay)} as ${split.per}: ${cash(split.pay)}.`
            : `The next 12 pays, ${mode === 'month' ? 'averaged per month' : 'added up for the year'}, against pay of ${cash(split.pay)} ${split.per}.`}
        </p>
      )}

      {/* Each pay's spending, read by Gemini on payday. */}
      <MonthlyInsights />

      {/* Left: groups against the rule (the one place groups are shown). Right: every account, as a ranked list. */}
      <div className="cols-2">
        <RuleCard budget={budget} split={split} unit={mode === 'period' ? 'this pay' : `per ${mode}`} />
        <div className="card stack gap-16">
          <div className="card-head">
            <h2 className="h2">By account</h2>
            {accountSlices.length > 1 && <span className="small muted">{accountSlices.length} accounts, largest first</span>}
          </div>
          {accountSlices.length === 0
            ? <p className="note">Nothing is sent to an account yet.</p>
            : <BarList slices={accountSlices} />}
        </div>
      </div>

      {/* What was actually spent, from uploaded bank and card exports (not the plan above). */}
      <SpendingCard />
    </>
  );
}
