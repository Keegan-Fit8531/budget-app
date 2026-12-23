import { fmtDay, todayISO } from '../../core/dates';
import { cash, money } from '../../core/money';
import type { Debt } from '../../core/types';
import type { Period } from '../../engine/periods';
import { ListGroup, ListLine, ListRest } from '../../ui/List';
import { planList } from './logic/planList';
import type { PlanSchedule } from './logic/schedule';

/**
 * A debt's payment plans, under the day each is next paid with what that day comes to. A tap opens the plan (by its id: at a
 * later pay the list has what will be left then, not what's owed today); the paid-off ones are folded at the end.
 */
export function DebtPlans({ debt: d, schedules, period, onEdit }: { debt: Debt; schedules: readonly PlanSchedule[]; period: Period; onEdit: (planId: string) => void }) {
  const { days, rest, paid, total } = planList(schedules, period.start, todayISO(), d.rules === 'gem');
  if (!days.length && !rest.length) return <p className="small muted">No payment plans yet. Add purchases to schedule payments.</p>;
  return (
    <>
      <p className="small muted">{cash(paid)} of {cash(total)} paid</p>
      <div className="list">
        {days.map(([date, lines]) => (
          <ListGroup key={date} title={fmtDay(date)} total={lines.length > 1 && money(lines.reduce((t, x) => t + x.amount, 0))}>
            {lines.map(({ plan: p, amount, label, warning }) => (
              <ListLine key={p.id} name={p.name} amount={money(amount)} onClick={() => onEdit(p.id)}
                note={<>{p.type === 'afterpay' && label ? label : `${cash(p.remaining)} left`}{warning && <span className="error block">{warning}</span>}</>} />
            ))}
          </ListGroup>
        ))}
        {rest.length > 0 && (
          <ListRest title="Nothing to pay">
            {rest.map((p) => <ListLine key={p.id} name={p.name} note={p.remaining > 0 ? 'left' : 'paid off'} amount={money(p.remaining)} onClick={() => onEdit(p.id)} />)}
          </ListRest>
        )}
      </div>
    </>
  );
}
