import { useMemo, useState, type ReactNode } from 'react';
import { todayISO } from '../../core/dates';
import { cash, money } from '../../core/money';
import type { SavingsGoal } from '../../core/types';
import { averageSplit, type planFor } from '../../engine/plan';
import { MonthList, type ShownRow } from '../../shared/MonthList';
import { useBudget } from '../../state/store';
import { CardHead, EditButton, Tile, Tiles } from '../../ui/Card';
import { AccIcon, Collapse, DetailsToggle, Dot } from '../../ui/components';
import { DetailTabs } from '../../ui/DetailParts';
import { Donut } from '../../ui/Donut';
import { useKept } from '../../ui/kept';
import { ListLine } from '../../ui/List';
import { CostModal } from './CostModal';
import { GoalCosts } from './GoalCosts';
import { GiftModal } from './GiftModals';
import { GoalPeople, GoalUnassigned } from './GoalGifts';
import { tracksPeople } from './logic/gifts';
import { summariseCosts, type GoalCostSummary } from './logic/goalcosts';
import { costSum, goalRing, goalStanding } from './logic/goalStanding';
import { firstPayToCome, type forecast } from './logic/savings';
import { walletLine } from './logic/wallet';
import { SpendModal } from './SpendModal';

/**
 * One savings goal: its ring, what's saved with what it's short or has spare beside it, its figures (`logic/goalStanding.ts`),
 * its costs by date and by category, then its Details: the sum behind it, and its people and bank moves as tabs.
 */
export function GoalCard({ f, plan, onEdit, extra }: { f: ReturnType<typeof forecast>; plan: ReturnType<typeof planFor>; onEdit: () => void; extra?: ReactNode }) {
  const { budget } = useBudget();
  const [open, setOpen] = useKept('open', false);
  const [adding, setAdding] = useState<'deposit' | 'cost' | 'spend' | null>(null);
  const today = todayISO(), g = f.goal;
  const acc = budget.accounts.find((a) => a.id === g.accountId);
  const c = g.costs?.length ? summariseCosts(budget, g, today) : undefined;
  const { start } = plan.period, counts = start >= firstPayToCome(budget, g, today).start && (!g.targetDate || start <= g.targetDate);
  const says = goalStanding(f, c, { sends: plan.accounts.find((a) => a.account.id === g.accountId)?.funded ?? 0, usual: averageSplit(budget, g.accountId), counts }, today);
  const ring = goalRing(budget, g, c, acc?.color ?? 'var(--brand-2)', today), gave = ring.slices.filter((x) => x.person);
  const people = tracksPeople(budget, g), moves = (g.bankMoves?.length ?? 0) > 0;
  const close = () => setAdding(null);

  return (
    <section className="card acct" data-flip={g.id}>
      <CardHead icon={<AccIcon color={acc?.color} name="piggy" />} title={g.name}
        sub={[acc && !acc.name.toLowerCase().includes(g.name.toLowerCase()) ? acc.name : null, g.note].filter(Boolean).join(' · ')}
        side={<>{extra}<EditButton label={`Edit ${g.name}: goal, payday split, money in and out`} onClick={onEdit} /></>} />

      <div className="row nowrap gap-16">
        <Donut {...ring} />
        <div className="acct-fig grow">
          <b className="fig">{cash(g.balance)}</b>
          <span className="acct-alloc">
            <span className="xs muted">{says.main.label}</span>
            <b className={says.main.tone ?? 'num'}>{says.main.value}</b>
          </span>
          {walletLine(g) && <span className="xs muted note-line">{walletLine(g)}</span>}
          {says.under && <span className="xs muted note-line">{says.under}</span>}
          {gave.length > 0 && <span className="key parts-key note-line">{gave.map((x) => <span key={x.label}><Dot color={x.color} small />{x.label}</span>)}</span>}
        </div>
      </div>

      {says.tiles.length > 0 && <Tiles>{says.tiles.map((t) => <Tile key={t.label} label={t.label} value={t.value} note={t.note} noteClass={t.tone} />)}</Tiles>}
      {people && <GoalUnassigned goal={g} />}
      {/* Above the costs, which can be a long list. One-off deposits (payday sends are separate, under Edit → Payday split). */}
      <div className="row wrap gap-8">
        {c && <button className="btn small" onClick={() => setAdding('cost')}>Add cost</button>}
        {c && <button className="btn small" onClick={() => setAdding('spend')}>Spend money</button>}
        <button className="btn small" onClick={() => setAdding('deposit')}>Add deposit</button>
      </div>
      {c && <GoalCosts goal={g} costs={c} />}

      {(c || people || moves) && (
        <>
          <DetailsToggle open={open} onChange={setOpen} />
          <Collapse open={open} stacked>
            <div className="acct-body sections">
              {c && <CostSum goal={g} costs={c} />}
              <DetailTabs name={g.name} tabs={[
                people && { id: 'people', label: 'People', content: <GoalPeople goal={g} /> },
                moves && { id: 'bank', label: 'Bank moves', content: <BankMoves goal={g} /> },
              ]} />
            </div>
          </Collapse>
        </>
      )}

      {adding === 'deposit' && <GiftModal goal={g} onClose={close} />}
      {adding === 'cost' && <CostModal goal={g} onClose={close} />}
      {adding === 'spend' && <SpendModal goal={g} onClose={close} />}
    </section>
  );
}

/** How what it's short by (or has spare) is worked out. */
function CostSum({ goal, costs }: { goal: SavingsGoal; costs: GoalCostSummary }) {
  const lines = costSum(goal, costs, todayISO()), end = lines.length - 1;
  if (!lines.length) return <p className="small muted">Set a target date with Edit to check costs without a due date.</p>;
  return (
    <div className="list">
      {lines.map((l, i) => <ListLine key={l.label} name={i === end ? <b>{l.label}</b> : l.label} amount={i === end ? <span className={l.amount < 0 ? 'neg' : 'pos'}>{money(Math.abs(l.amount))}</span> : money(l.amount, { sign: i > 0 })} />)}
    </div>
  );
}

/** Money paid into or taken out of a goal's fund, seen in your bank accounts. */
function BankMoves({ goal: g }: { goal: SavingsGoal }) {
  const { budget } = useBudget();
  const { accounts } = budget, moves = g.bankMoves;
  const rows = useMemo(() => (moves ?? []).map((m, i): ShownRow => ({
    id: String(i), date: m.date, amount: m.amount, show: signed(m.amount),
    name: `${m.amount > 0 ? 'From' : 'To'} ${accounts.find((a) => a.id === m.from)?.name ?? 'your bank'}`,
    more: () => (m.counted ? `${m.amount > 0 ? 'Added to' : 'Taken off'} the balance (after it was last updated)` : 'Already in the balance'),
  })).reverse().sort((x, y) => y.date.localeCompare(x.date)), [moves, accounts]);
  return <MonthList rows={rows} what="moves" total={netIn} />;
}
const signed = (c: number) => `${c < 0 ? '−' : '+'}${money(Math.abs(c))}`;
/** What a month's moves come to. */
const netIn = (rows: readonly ShownRow[]) => signed(rows.reduce((t, r) => t + r.amount, 0));
