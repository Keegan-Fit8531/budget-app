import { MonthList, type ShownRow } from '../../shared/MonthList';
import { SyncPill } from '../../shared/SyncPill';
import { useMemo, useState, type ReactNode } from 'react';
import { Donut } from '../../ui/Donut';
import { Icon } from '../../ui/Icon';
import { AccIcon, Disclosure, MoveButtons, ReorderToggle, useFlip } from '../../ui/components';
import { placed } from '../../ui/kept';
import { moveAmong } from '../../core/order';
import { bankSync } from '../../services/bank/bank';
import { GoalCosts } from './GoalCosts';
import { AddMoneyButton, GoalPeople } from './GoalGifts';
import { savedSlices, tracksPeople } from './logic/gifts';
import { summariseCosts } from './logic/goalcosts';
import { paidDirect } from './logic/contributions';
import { SavingsChart } from './SavingsChart';
import { fmtShort, monthName, todayISO } from '../../core/dates';
import { averageSplit, planFor } from '../../engine/plan';
import { PayNav, useViewPeriod } from '../../state/period';
import { cash, money } from '../../core/money';
import { forecast } from './logic/savings';
import { isKiwiSaver, kiwiPerPay } from './logic/kiwisaver';
import { KiwiSaverCard } from './KiwiSaver';
import { useBudget } from '../../state/store';
import type { SavingsGoal } from '../../core/types';
import { GoalModal } from './GoalModal';
import { GoalEditModal } from './GoalEditModal';
import { CardHead, EditButton, Tile, Tiles } from '../../ui/Card';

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

  const forecasts = goals.map((g) => forecast(budget, g, today));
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
  const saved = goals.reduce((t, g) => t + g.balance, 0);
  const kiwi = kiwiPerPay(budget)?.total ?? 0;
  const kiwiSaved = kiwis.reduce((t, g) => t + g.balance, 0);

  return (
    <>
      <PayNav title="Savings" />

      <section className="stats">
        <Tile label="Saved so far" value={cash(saved)} />
        <div className="stat">
          <span className="small muted">{monthName(period.start)} pay</span>
          <b>{cash(goals.reduce((t, g) => t + (plan.accounts.find((a) => a.account.id === g.accountId)?.funded ?? 0), 0))}</b>
          <span className="small muted">normally {cash(goals.reduce((t, g) => t + averageSplit(budget, g.accountId), 0))}</span>
        </div>
        {kiwis.length > 0 ? (
          <div className="stat"><span className="small muted">KiwiSaver</span><b>{cash(kiwiSaved, { whole: true })}</b>{kiwi > 0 && <span className="small muted">+{cash(kiwi)} each pay, from your salary</span>}</div>
        ) : kiwi > 0 && (
          <div className="stat"><span className="small muted">KiwiSaver each pay</span><b>{cash(kiwi)}</b><span className="small muted">you + employer, after tax</span></div>
        )}
      </section>

      {all.length === 0 && (
        <div className="note stack gap-8">
          <span>Add a goal to start tracking your savings.</span>
          <button className="btn small primary" style={{ alignSelf: 'flex-start' }} onClick={() => setModal({})}><Icon name="plus" size={16} /> Add goal</button>
        </div>
      )}

      <div ref={flip.ref} className={`stack gap-20${reorder ? ' reordering' : ''}`}>
        {placed([
          forecasts.map((f) => <GoalCard key={f.goal.id} f={f} plan={plan} extra={<>{pill(f.goal)}{mover(f.goal, goals)}</>} onEdit={() => setModal({ goal: f.goal })} />),
          kiwis.map((g) => <KiwiSaverCard key={g.id} goal={g} extra={<>{pill(g)}{mover(g, kiwis)}</>} onEdit={() => setModal({ goal: g })} />),
        ])}
      </div>
      {(goals.length > 1 || kiwis.length > 1) && <ReorderToggle on={reorder} onChange={setReorder} />}

      {goals.length > 0 && <SavingsChart budget={budget} goals={goals} />}

      {modal && (modal.goal ? <GoalEditModal goal={modal.goal} onClose={() => setModal(null)} /> : <GoalModal onClose={() => setModal(null)} />)}
    </>
  );
}

/** Money paid into or taken out of a goal's fund, seen in your bank accounts (ANZ → Kernel). */
function BankMoves({ goal: g }: { goal: SavingsGoal }) {
  const { budget } = useBudget();
  const { accounts } = budget, moves = g.bankMoves;
  const rows = useMemo(() => (moves ?? []).map((m, i): ShownRow => ({
    id: String(i), date: m.date, amount: m.amount, show: signed(m.amount),
    name: `${m.amount > 0 ? 'From' : 'To'} ${accounts.find((a) => a.id === m.from)?.name ?? 'your bank'}`,
    more: () => (m.counted ? `${m.amount > 0 ? 'Added to' : 'Taken off'} the balance (after it was last updated)` : 'Already in the balance'),
  })).reverse().sort((x, y) => y.date.localeCompare(x.date)), [moves, accounts]);
  return <Disclosure title="Moved from your bank" meta={`${rows.length} · latest ${fmtShort(rows[0].date)}`}><MonthList rows={rows} what="moves" total={netIn} /></Disclosure>;
}
const signed = (c: number) => `${c < 0 ? '−' : '+'}${money(Math.abs(c))}`;
/** What a month's moves come to. */
const netIn = (rows: readonly ShownRow[]) => signed(rows.reduce((t, r) => t + r.amount, 0));

/** One savings goal: a short summary (pie, saved, one status line), then its costs and money in and out. */
function GoalCard({ f, plan, onEdit, extra }: { f: ReturnType<typeof forecast>; plan: ReturnType<typeof planFor>; onEdit: () => void; extra?: ReactNode }) {
  const { budget } = useBudget();
  const today = todayISO();
  const g = f.goal;
  const acc = budget.accounts.find((a) => a.id === g.accountId);
  const funded = plan.accounts.find((a) => a.account.id === g.accountId);
  const people = tracksPeople(budget, g);
  const costs = g.costs ?? [];
  const c = costs.length ? summariseCosts(budget, g, today) : undefined;
  // What the goal is aiming for: its target, or (for a goal with costs, like the wedding) the total costs.
  const aim = g.target ?? (c ? c.total : undefined);
  // Costs already paid by someone directly (not from the fund) count as covered.
  const direct = paidDirect(g);
  const pct = aim ? Math.min(100, ((g.balance + direct) / aim) * 100) : 0;
  const color = acc?.color ?? 'var(--brand-2)';
  const slices = people && savedSlices(budget, g, aim).length
    ? savedSlices(budget, g, aim)
    : aim ? [{ label: 'Saved', value: g.balance, color }, ...(direct ? [{ label: 'Paid already', value: direct, color: 'var(--muted)' }] : []), { label: 'To go', value: Math.max(0, aim - g.balance - direct), color: 'var(--soft)' }]
    : [{ label: 'Saved', value: 1, color }];
  const usual = averageSplit(budget, g.accountId);
  const thisPay = funded?.funded ?? 0;
  const when = g.targetDate ? `${fmtShort(g.targetDate)} ${g.targetDate.slice(0, 4)}` : '';

  // One status line: the thing to know about this goal right now.
  let status: { text: string; tone: 'pos' | 'neg' | 'muted' };
  if (c && c.leftAtTarget !== undefined) {
    status = c.leftAtTarget < 0
      ? { text: `${cash(-c.leftAtTarget, { whole: true })} short of the costs by ${when}${c.neededPerPay ? ` · send ${cash(c.neededPerPay, { whole: true })} a pay to cover it` : ''}`, tone: 'neg' }
      : { text: `Costs covered by ${when}, with ${cash(c.leftAtTarget, { whole: true })} spare`, tone: 'pos' };
  } else if (g.target && f.remaining === 0) status = { text: 'Goal reached', tone: 'pos' };
  else if (f.onTrack === false && f.requiredPerPay !== undefined) status = { text: `Behind: send ${cash(f.requiredPerPay, { whole: true })} a pay to reach it by ${when}`, tone: 'neg' };
  else if (f.onTrack === true) status = { text: `On track for ${when}`, tone: 'pos' };
  else if (g.target && f.reachedBy) status = { text: `Reached by about ${monthName(f.reachedBy)} ${f.reachedBy.slice(0, 4)}`, tone: 'muted' };
  else status = { text: `About ${cash(f.projected, { whole: true })} in 12 pays`, tone: 'muted' };

  return (
    <section className="card acct" data-flip={g.id}>
      <CardHead icon={<AccIcon color={acc?.color} name="piggy" />} title={g.name}
        sub={[acc && !acc.name.toLowerCase().includes(g.name.toLowerCase()) ? acc.name : null, g.note].filter(Boolean).join(' · ')}
        side={<>{extra}<EditButton label={`Edit ${g.name}: goal, payday split, money in and out`} onClick={onEdit} /></>} />

      <div className="row nowrap gap-20" style={{ alignItems: 'center' }}>
        <Donut size={104} slices={slices}>
          <b className="h3">{aim ? `${Math.round(pct)}%` : cash(g.balance, { whole: true })}</b>
          <span className="xs muted">{direct ? 'covered' : 'saved'}</span>
        </Donut>
        <div className="grow min0 stack gap-4">
          <b className="fig lg">{cash(g.balance, { whole: true })}</b>
          <span className="small muted">{aim ? `of ${cash(aim, { whole: true })}${g.target ? ' target' : ' costs'}` : 'saved'}{direct && !c ? ` · ${cash(direct, { whole: true })} paid already` : ''}</span>
          <span className={`small ${status.tone}`}>{status.text}</span>
        </div>
      </div>

      <Tiles>
        {/* The page header names the pay; "This pay" fits the tile on a phone. */}
        <Tile label="This pay" value={cash(thisPay, { whole: true })} note={thisPay !== usual ? `usually ${cash(usual, { whole: true })}` : 'as usual'} />
        <Tile label="Pays left" value={f.periodsLeft ?? '—'} note={g.targetDate ? `to ${fmtShort(g.targetDate)}` : 'no date set'} />
        <Tile label={c ? 'Still to pay' : 'In 12 pays'} value={cash(c ? Math.max(0, c.total - c.paid) : f.projected, { whole: true })} note={c ? `${costs.length} cost${costs.length === 1 ? '' : 's'}` : 'projected'} />
      </Tiles>

      {/* One-off deposits (payday sends are separate, under Edit → Payday split). */}
      <div className="row wrap gap-8">
        <AddMoneyButton goal={g} />
      </div>

      {people && <GoalPeople goal={g} />}

      {costs.length > 0 && <div style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--s-4)' }}><GoalCosts goal={g} /></div>}

      {(g.bankMoves?.length ?? 0) > 0 && <BankMoves goal={g} />}

    </section>
  );
}
