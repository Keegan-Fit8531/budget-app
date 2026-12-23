import { useState } from 'react';
import { colorAt } from '../../core/colors';
import { addDays, fmtDay, fmtShort, todayISO } from '../../core/dates';
import { periodContaining } from '../../engine/periods';
import { costCategories, costGroups, costTotal, leftOn, removeSpend, savedToday, spentOn, summariseCosts } from './logic/goalcosts';
import { cash, money } from '../../core/money';
import { useBudget } from '../../state/store';
import type { ReactNode } from 'react';
import type { GoalCost, SavingsGoal } from '../../core/types';
import { CostCategoriesModal } from './CostCategories';
import { Donut } from '../../ui/Donut';
import { paidShares } from './logic/contributions';
import { Icon } from '../../ui/Icon';
import { Disclosure, Dot, Modal } from '../../ui/components';
import { ListGroup, ListLine } from '../../ui/List';
import { CostModal } from './CostModal';
import { SpendModal } from './SpendModal';

/** Costs paid from a savings goal (e.g. the wedding): what's due when, and whether the fund will cover it. */
export function GoalCosts({ goal }: { goal: SavingsGoal }) {
  const { budget } = useBudget();
  const today = todayISO();
  const [modal, setModal] = useState<{ cost?: GoalCost } | null>(null);
  const [spending, setSpending] = useState(false);
  const [editCats, setEditCats] = useState(false);
  const groupKey = `paydays.costgroups.${goal.id}`;
  const [openGroups, setOpenGroups] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(groupKey) ?? '[]'); } catch { return []; } });
  const toggleGroup = (cat: string) => setOpenGroups((o) => {
    const next = o.includes(cat) ? o.filter((x) => x !== cat) : [...o, cat];
    try { localStorage.setItem(groupKey, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  const s = summariseCosts(budget, goal, today);
  const costs = goal.costs ?? [];
  const cats = costCategories(budget);
  const catColor = (c: string) => colorAt(Math.max(0, cats.indexOf(c)));

  const groups = costGroups(budget, goal, s.checks);

  return (
    <div className="stack gap-12">
      {costs.length === 0 && <p className="small muted">Add the costs this has to cover (venue, photographer…), with due dates if they have one. They're checked against what you'll have saved.</p>}

      {costs.length > 0 && (
        // What's left to pay, with the split by category as a small ring; each category's share is on its row.
        <div className="row gap-16">
          <Donut size={72} slices={groups.map((g) => ({ label: g.cat, value: g.total, color: catColor(g.cat) }))} />
          <div className="grow">
            <span className="fig-sm block">{cash(s.toPay, { whole: true })} <span className="small muted" style={{ fontWeight: 400 }}>still to pay</span></span>
            <span className="small muted">of {cash(s.total, { whole: true })}{s.paid > 0 ? ` · ${cash(s.paid, { whole: true })} paid` : ''}</span>
          </div>
        </div>
      )}

      <div className="row wrap gap-8">
        <button className="btn small primary" onClick={() => setModal({})}><Icon name="plus" size={16} /> Add cost</button>
        {costs.length > 0 && <button className="btn small" onClick={() => setSpending(true)}>Spend money</button>}
        <button className="btn small ghost" onClick={() => setEditCats(true)}>Categories</button>
      </div>

      {costs.length > 0 && (
        <>
          {/* A category at a time: what's left to pay first, then what's paid. Only what's short, or has no date to check, says so. */}
          <div className="list">
            {groups.map((g) => (
              <ListGroup key={g.cat} open={openGroups.includes(g.cat)} onToggle={() => toggleGroup(g.cat)} title={<><Dot color={catColor(g.cat)} />{g.cat}</>} total={money(g.total)}
                note={g.short ? <span className="neg">{cash(g.short)} short</span> : g.left === 0 ? 'all paid' : g.left !== g.total ? `${cash(g.left)} to pay` : undefined}>
                {g.open.map(({ cost: c, by, covered, short }) => (
                  <CostLines key={c.id} goal={goal} cost={c} onEdit={() => setModal({ cost: c })}
                    note={<>{[c.due && `due ${fmtShort(c.due)}`, spentOn(c) > 0 && `${cash(spentOn(c))} spent of ${cash(c.amount)}`, !by && 'needs a date'].filter(Boolean).join(' · ')}
                      {by && !covered && <span className="neg">{c.due ? ' · ' : ''}{cash(short)} short</span>}</>} />
                ))}
                {g.done.map((c) => <CostLines key={c.id} goal={goal} cost={c} done onEdit={() => setModal({ cost: c })} note={paidNote(c)} />)}
              </ListGroup>
            ))}
          </div>
          <Disclosure title="How costs are checked">
            <p className="small muted">
              A cost is short when the fund won’t have enough by the time it’s due. One paid by someone didn’t come from the fund.{' '}
              {goal.targetDate
                ? <>Costs without a due date are checked against {fmtDay(goal.targetDate)} (the last pay that counts is {fmtDay(periodContaining(addDays(goal.targetDate, -1), budget.settings).start)}).</>
                : <>Set a target date with Edit to check costs without a due date.</>}
            </p>
          </Disclosure>
        </>
      )}

      {modal && <CostModal goal={goal} cost={modal.cost} onClose={() => setModal(null)} />}
      {spending && <SpendModal goal={goal} onClose={() => setSpending(false)} />}
      {editCats && <CostCategoriesModal onClose={() => setEditCats(false)} />}
    </div>
  );
}

/** When a cost was paid, and by whom when it wasn't from the fund. */
function paidNote(c: GoalCost): string {
  const shares = paidShares(c), over = spentOn(c) - c.amount;
  const when = c.paidOn ? `paid ${fmtShort(c.paidOn)} ${c.paidOn.slice(0, 4)}` : c.paid ? 'paid' : 'spent';
  const by = c.paidOutside ? ` by ${shares.length > 1 ? shares.map((x) => `${x.person} ${cash(x.amount)}`).join(' + ') : shares[0]?.person || '…'}` : '';
  return `${when}${by}${over > 0 ? ` · ${cash(over)} over` : ''}`;
}

/** One cost: what's left of it (all of it once it's paid). A tap opens it. Then each time money was spent on it: a tap takes that off. */
function CostLines({ goal, cost, note, done, onEdit }: { goal: SavingsGoal; cost: GoalCost; note: ReactNode; done?: boolean; onEdit: () => void }) {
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
      <ListLine name={cost.name} note={note} amount={money(done ? costTotal(cost) : leftOn(cost))} muted={done} onClick={onEdit} />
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
