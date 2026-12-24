import { useMemo, useState } from 'react';
import { monthName, todayISO } from '../../core/dates';
import { cash } from '../../core/money';
import { moveAmong } from '../../core/order';
import type { SavingsGoal } from '../../core/types';
import { averageSplit, planFor } from '../../engine/plan';
import { bankSync } from '../../services/bank/bank';
import { SyncPill } from '../../shared/SyncPill';
import { PayNav, useViewPeriod } from '../../state/period';
import { useBudget } from '../../state/store';
import { Tile } from '../../ui/Card';
import { CardColumns, MoveButtons, ReorderToggle, useFlip } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { placed } from '../../ui/kept';
import { GoalCard } from './GoalCard';
import { GoalEditModal } from './GoalEditModal';
import { GoalModal } from './GoalModal';
import { KiwiSaverCard } from './KiwiSaver';
import { isKiwiSaver, kiwiPerPay } from './logic/kiwisaver';
import { forecast } from './logic/savings';
import { SavingsChart } from './SavingsChart';

export function SavingsPage() {
  const { budget, update } = useBudget();
  const all = budget.savings ?? [];
  // KiwiSaver comes from your salary and is locked in: it has its own card, and isn't in the payday totals or projection.
  // (Kept from one render to the next, so the chart's projection is only worked out again when the budget changes.)
  const goals = useMemo(() => (budget.savings ?? []).filter((g) => !isKiwiSaver(g)), [budget.savings]);
  const kiwis = all.filter(isKiwiSaver);
  const today = todayISO();
  const [modal, setModal] = useState<{ goal?: SavingsGoal } | null>(null);
  const { period } = useViewPeriod();
  const plan = useMemo(() => planFor(budget, period), [budget, period]);

  const [reorder, setReorder] = useState(false);
  const flip = useFlip(all.map((g) => g.id).join());
  // Goals and KiwiSaver cards are each moved among their own kind (they're shown in two runs).
  const mover = (g: SavingsGoal, list: SavingsGoal[]) => {
    if (!reorder || list.length < 2) return null;
    const order = list.map((x) => x.id);
    const i = order.indexOf(g.id);
    return <MoveButtons name={g.name} first={i === 0} last={i === order.length - 1}
      onMove={(dir) => { flip.capture(); update((b) => { moveAmong(b.savings ?? [], order, g.id, dir); return b; }, { say: '' }); }} />;
  };
  // Its balance from the bank connection (KiwiSaver, an investment), when it's linked.
  const pill = (g: SavingsGoal) => {
    const s1 = bankSync(budget, `saving:${g.id}`), s2 = bankSync(budget, `account:${g.accountId}`);
    return s1.linked || s2.linked ? <SyncPill source="bank" at={s1.at ?? s2.at ?? g.asOf} /> : <SyncPill source="entered" at={g.asOf} />;
  };
  const sum = (list: SavingsGoal[], of: (g: SavingsGoal) => number) => list.reduce((t, g) => t + of(g), 0);
  const sends = sum(goals, (g) => plan.accounts.find((a) => a.account.id === g.accountId)?.funded ?? 0), usual = sum(goals, (g) => averageSplit(budget, g.accountId));
  const kiwi = kiwiPerPay(budget)?.total ?? 0;
  const goalCards = goals.map((g) => <GoalCard key={g.id} f={forecast(budget, g, today)} plan={plan} extra={<>{pill(g)}{mover(g, goals)}</>} onEdit={() => setModal({ goal: g })} />);
  const kiwiCards = kiwis.map((g) => <KiwiSaverCard key={g.id} goal={g} extra={<>{pill(g)}{mover(g, kiwis)}</>} onEdit={() => setModal({ goal: g })} />);

  return (
    <>
      <PayNav title="Savings" />

      <section className="stats">
        <Tile label="Saved so far" value={cash(sum(goals, (g) => g.balance))} note={kiwis.length ? `plus ${cash(sum(kiwis, (g) => g.balance), { whole: true })} KiwiSaver` : undefined} />
        <Tile label={`${monthName(period.start)} pay`} value={cash(sends)} note={sends === usual ? undefined : `normally ${cash(usual)}`} />
        {/* What goes in each pay is on its card; without one (only payslips), here. */}
        {kiwis.length === 0 && kiwi > 0 && <Tile label="KiwiSaver each pay" value={cash(kiwi)} note="you + employer, after tax" />}
      </section>

      {all.length === 0 && (
        <div className="note stack gap-8">
          <span>Add a goal to start tracking your savings.</span>
          <button className="btn small primary" style={{ alignSelf: 'flex-start' }} onClick={() => setModal({})}><Icon name="plus" size={16} /> Add goal</button>
        </div>
      )}

      {/* On a laptop: goals down the left, KiwiSaver on the right. */}
      <CardColumns innerRef={flip.ref} className={reorder ? 'reordering' : undefined}>
        {goalCards.length && kiwiCards.length ? [goalCards, kiwiCards].map((cards, i) => <div key={i} className="card-col">{placed(cards)}</div>) : [...goalCards, ...kiwiCards]}
      </CardColumns>
      {(goals.length > 1 || kiwis.length > 1) && <ReorderToggle on={reorder} onChange={setReorder} />}

      {goals.length > 0 && <SavingsChart budget={budget} goals={goals} />}

      {modal && (modal.goal ? <GoalEditModal goal={modal.goal} onClose={() => setModal(null)} /> : <GoalModal onClose={() => setModal(null)} />)}
    </>
  );
}
