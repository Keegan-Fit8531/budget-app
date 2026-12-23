import { todayISO } from '../../core/dates';
import { money } from '../../core/money';
import { dayMark } from '../../core/order';
import type { Item } from '../../core/types';
import { monthTitle } from '../../shared/monthRows';
import { useBudget } from '../../state/store';
import { ListGroup, ListLine, ListRest } from '../../ui/List';
import { costList, type CostLine } from './logic/costList';

/** The costs paid from an account: what comes out next, by month, then what's put aside, with the finished ones folded at the end. A tap opens the cost. */
export function CostList({ accountId, onEdit }: { accountId: string; onEdit: (i: Item) => void }) {
  const { budget } = useBudget();
  const today = todayISO();
  const groups = costList(budget, accountId, today);
  if (!groups.length) return <p className="small muted">No costs yet.</p>;
  const line = (l: CostLine, i: number, all: CostLine[]) => (
    <ListLine key={l.id} name={l.name} note={l.note} amount={l.amount === undefined ? '—' : money(l.amount)}
      day={l.date && dayMark(all as { date: string }[], i)} onClick={() => onEdit(l.item!)} href={l.item ? undefined : '#/debts'} />
  );
  return (
    <div className="list">
      {groups.map(({ key, lines }) => (key === 'finished'
        ? <ListRest key={key} title="Finished">{lines.map(line)}</ListRest>
        : <ListGroup key={key} title={key === 'aside' ? 'Put aside each payday' : monthTitle(key, today)}>{lines.map(line)}</ListGroup>))}
    </div>
  );
}
