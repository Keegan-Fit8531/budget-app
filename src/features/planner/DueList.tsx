import { useState } from 'react';
import { createPortal } from 'react-dom';
import { addDays, fmtDay, type ISODate } from '../../core/dates';
import { money } from '../../core/money';
import type { Item } from '../../core/types';
import { dueShare, type Due } from '../../engine/plan';
import { ItemModal } from '../../shared/ItemModal';
import { useBudget } from '../../state/store';
import { useKept } from '../../ui/kept';
import { ListGroup, ListLine } from '../../ui/List';
import { dueDays } from './logic/dueList';
import { dueItem } from './logic/splitRow';

/**
 * The Planner's payments due: from today in the pay you're in, or all of the pay being viewed. A heading for each day
 * with its total, the first few days, then Show all. A shared bill is your share, as the payday split counts it. A tap
 * opens the cost, or the page a debt's or a goal's payment is set on.
 */
export function DueList({ upcoming, isCurrent, today }: { upcoming: Due[]; isCurrent: boolean; today: ISODate }) {
  const { budget } = useBudget();
  const [all, setAll] = useKept('all due', false);
  const [cost, setCost] = useState<Item | null>(null);
  const days = dueDays(upcoming, all ? undefined : 8), first = dueDays(upcoming, 8);
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="h2">{isCurrent ? 'Coming up before next pay' : 'Due this pay'}</h2>
        <span className="small muted">{upcoming.length} payment{upcoming.length === 1 ? '' : 's'}</span>
      </div>
      {!upcoming.length && <p className="muted small">Nothing else due this pay.</p>}
      <div className="list">
        {days.map(([date, dues]) => (
          <ListGroup key={date} title={date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : fmtDay(date)}
            total={dues.length > 1 && money(dues.reduce((t, d) => t + dueShare(d), 0))}>
            {dues.map((d, i) => {
              const account = budget.accounts.find((a) => a.id === d.item.accountId)?.name, item = dueItem(budget, d);
              return <ListLine key={`${d.item.id}-${i}`} name={d.item.name} amount={money(dueShare(d))}
                onClick={item && (() => setCost(item))} href={item ? undefined : d.item.id.startsWith('save-') ? '#/savings' : '#/debts'}
                note={[account !== d.item.name && account, d.back && 'your share'].filter(Boolean).join(' · ')} />;
            })}
          </ListGroup>
        ))}
      </div>
      {(all || first.length < dueDays(upcoming).length) && <button className="btn small ghost" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${upcoming.length}`}</button>}
      {cost && createPortal(<ItemModal item={cost} onClose={() => setCost(null)} />, document.body)}
    </section>
  );
}
