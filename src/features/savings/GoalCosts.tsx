import { useState, type ReactNode } from 'react';
import { colorAt } from '../../core/colors';
import { fmtShort, fmtWhen, todayISO } from '../../core/dates';
import { cash, money } from '../../core/money';
import { dayMark } from '../../core/order';
import type { Cents, GoalCost, SavingsGoal } from '../../core/types';
import { monthTitle } from '../../shared/monthRows';
import { useBudget } from '../../state/store';
import { Dot, Modal } from '../../ui/components';
import { Donut } from '../../ui/Donut';
import { useKept } from '../../ui/kept';
import { ListGroup, ListLine, ListRest } from '../../ui/List';
import { CostCategoriesModal } from './CostCategories';
import { CostModal } from './CostModal';
import { costDates } from './logic/costDates';
import { costCategories, costGroups, costTotal, leftOn, removeSpend, savedToday, spentOn, type CostCheck, type CostGroup, type GoalCostSummary } from './logic/goalcosts';

/**
 * A goal's costs on its card, by when they're paid: what's still to pay by month, what has no date, then what's paid, folded. A tap
 * opens the cost. Then what they all come to, as a ring, and each category in it with what's left to pay of it: a tap opens its costs.
 */
export function GoalCosts({ goal, costs }: { goal: SavingsGoal; costs: GoalCostSummary }) {
  const { budget } = useBudget();
  const today = todayISO();
  const [cost, setCost] = useState<GoalCost | null>(null);
  const [editing, setEditing] = useState(false);
  const { months, undated, done } = costDates(goal, costs.checks);
  const total = (costs: number, sum: Cents) => costs > 1 && money(sum);
  const paid = done.reduce((t, d) => t + costTotal(d.cost), 0);
  const cats = costCategories(budget), groups = costGroups(budget, goal, costs.checks).map((g) => ({ ...g, color: colorAt(cats.indexOf(g.cat)) }));
  return (
    <div className="list">
      {months.map((m) => (
        <ListGroup key={m.key} title={monthTitle(m.key, today)} total={total(m.costs.length, m.left)}>
          {m.costs.map((c, i) => <CostLines key={c.cost.id} goal={goal} cost={c.cost} day={dayMark(m.costs, i)} note={openNote(c, c.date < today && 'overdue')} onEdit={() => setCost(c.cost)} />)}
        </ListGroup>
      ))}
      {/* All checked on the goal's date, so which of them runs short is only their order: the figure beside the balance says how much. */}
      {undated.length > 0 && (
        <ListGroup title={goal.targetDate ? `By ${fmtWhen(goal.targetDate, today)}` : 'No date'} note={goal.targetDate && 'no date yet'} total={total(undated.length, undated.reduce((t, c) => t + leftOn(c.cost), 0))}>
          {undated.map((c) => <CostLines key={c.cost.id} goal={goal} cost={c.cost} day="" note={spentNote(c.cost)} onEdit={() => setCost(c.cost)} />)}
        </ListGroup>
      )}
      {done.length > 0 && (
        <ListRest title="Paid" total={money(paid)}>
          {done.map((d) => <CostLines key={d.cost.id} goal={goal} cost={d.cost} day="" done note={words(d.date && fmtWhen(d.date, today), d.how, over(d.cost))} onEdit={() => setCost(d.cost)} />)}
        </ListRest>
      )}
      {/* (Paid, above, has what's paid, but for a cost paid in part.) */}
      <ListGroup mark={groups.length > 1 && <Donut slices={groups.map((g) => ({ label: g.cat, value: g.total, color: g.color }))} size={72} />}
        title="All costs" note={costs.paid !== paid && `${cash(costs.paid)} paid`} total={money(costs.total)} />
      {groups.length > 1 && groups.map((g) => <Category key={g.cat} goal={goal} group={g} color={g.color} onEdit={setCost} />)}
      <button className="btn small ghost" onClick={() => setEditing(true)}>Edit categories</button>
      {cost && <CostModal goal={goal} cost={cost} onClose={() => setCost(null)} />}
      {editing && <CostCategoriesModal onClose={() => setEditing(false)} />}
    </div>
  );
}

function Category({ goal, group: g, color, onEdit }: { goal: SavingsGoal; group: CostGroup; color: string; onEdit: (c: GoalCost) => void }) {
  const today = todayISO();
  const [open, setOpen] = useKept(`category ${g.cat}`, false);
  return (
    <ListGroup title={<><Dot color={color} />{g.cat}</>} total={money(g.total)} open={open} onToggle={() => setOpen(!open)}
      note={g.left === 0 ? 'all paid' : g.left !== g.total ? `${cash(g.left)} to pay` : undefined}>
      {g.open.map((c) => <CostLines key={c.cost.id} goal={goal} cost={c.cost} note={openNote(c, c.cost.due && `due ${fmtWhen(c.cost.due, today)}`)} onEdit={() => onEdit(c.cost)} />)}
      {g.done.map((c) => <CostLines key={c.id} goal={goal} cost={c} done note={words(c.paidOn ? `paid ${fmtWhen(c.paidOn, today)}` : c.paid ? 'paid' : 'spent', over(c))} onEdit={() => onEdit(c)} />)}
    </ListGroup>
  );
}

const words = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');
const over = (c: GoalCost) => spentOn(c) > c.amount && `${cash(spentOn(c) - c.amount)} over`;
const spentNote = (c: GoalCost) => (spentOn(c) > 0 ? `${cash(spentOn(c))} spent of ${cash(c.amount)}` : '');
/** Beside a cost still to pay: `when`, what's been spent on it, and what it's short on the day. */
function openNote({ cost: c, by, covered, short }: CostCheck, when?: string | false): ReactNode {
  const text = words(when, spentNote(c));
  return by && !covered ? <>{text && `${text} · `}<span className="neg">{cash(short)} short</span></> : text;
}

/** One cost: what's left of it (all of it once it's paid). A tap opens it. Then each time money was spent on it: a tap takes that off. */
function CostLines({ goal, cost, day, note, done, onEdit }: { goal: SavingsGoal; cost: GoalCost; day?: string; note: ReactNode; done?: boolean; onEdit: () => void }) {
  const { budget, update } = useBudget();
  // Undoing a spend asks whether the money goes back into the saved balance.
  const [undo, setUndo] = useState<{ id: string; amount: number; date: string } | null>(null);
  const undoSpend = (putBack: boolean) => {
    if (!undo) return;
    const id = undo.id;
    update((b) => { const g = (b.savings ?? []).find((y) => y.id === goal.id); if (g) removeSpend(b, g, cost.id, id, putBack); return b; }, { say: 'Removed' });
    setUndo(null);
  };
  // What's in the fund now (the saved balance and the paydays since it was updated).
  const now = undo ? savedToday(budget, goal, todayISO()) : 0;
  return (
    <>
      <ListLine day={day} name={cost.name} note={note} amount={money(done ? costTotal(cost) : leftOn(cost))} muted={done} onClick={onEdit} />
      {[...(cost.spends ?? [])].sort((a, b) => a.date.localeCompare(b.date)).map((x) => (
        <ListLine key={x.id} muted day="" name={x.note || 'Spent'} note={fmtShort(x.date)} amount={money(x.amount)} onClick={() => setUndo(x)} />
      ))}
      {undo && (
        <Modal title={<>Remove {cash(undo.amount)} spent on {fmtShort(undo.date)}?</>} onClose={() => setUndo(null)}>
          <p className="small muted">
            It comes off {cost.name} either way. Choose what happens to the saved balance, now {cash(now)}.
          </p>
          <button className="btn primary" onClick={() => undoSpend(true)}>Put {cash(undo.amount)} back: balance becomes {cash(now + undo.amount)}</button>
          <button className="btn" onClick={() => undoSpend(false)}>Leave the balance at {cash(now)}</button>
          <p className="small muted">Leave it if the balance already shows the real amount (e.g. you've updated it since, or the spend was more than was saved).</p>
          <div className="row end">
            <button className="btn" onClick={() => setUndo(null)}>Cancel</button>
          </div>
        </Modal>
      )}
    </>
  );
}
