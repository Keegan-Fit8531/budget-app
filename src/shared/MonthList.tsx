import { useMemo, type ReactNode } from 'react';
import { todayISO } from '../core/dates';
import { dayMark } from '../core/order';
import { useKept } from '../ui/kept';
import { ListGroup, ListLine } from '../ui/List';
import { monthGroups, monthTitle, openMonths, rowSearch, type MonthRow } from './monthRows';

/** A list longer than this has a search box. */
const SEARCH_OVER = 50;

/** A row as it's shown: what the month list needs to know, and how the amount and a tap look. */
export interface ShownRow extends MonthRow { show: string; muted?: boolean; note?: ReactNode; more?: () => ReactNode; onClick?: () => void }

type Total<R> = (rows: readonly R[], open: boolean) => string | undefined;

/**
 * A long list like a bank statement: a search box when it's over 50 rows, what's pending, then a heading for each month
 * that opens and folds. `total` says what a heading's rows come to. Give it the same `rows` until they change.
 */
export function MonthList<R extends ShownRow>({ rows, what, total }: { rows: readonly R[]; what: string; total?: Total<R> }) {
  const search = useMemo(() => rowSearch(rows), [rows]);
  const [typed, setTyped] = useKept('search', '');
  const found = useMemo(() => search(typed), [search, typed]);
  if (!rows.length) return null;
  const searching = found !== rows;
  return (
    <div className="list">
      {rows.length > SEARCH_OVER && (
        <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" aria-label={`Search ${what}`}
          placeholder={`Search ${rows.length.toLocaleString('en-NZ')} ${what}`} value={typed} onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); /* puts a phone's keyboard away */ }} />
      )}
      {searching && <ListGroup title={found.length ? `${found.length} found` : 'Nothing found'} total={total?.(found, true)} />}
      <Months key={String(searching)} name={searching ? '' : 'months'} rows={found} total={total} />
    </div>
  );
}

function Months<R extends ShownRow>({ name, rows, total }: { name: string; rows: readonly R[]; total?: Total<R> }) {
  const groups = useMemo(() => monthGroups(rows), [rows]);
  const first = useMemo(() => openMonths(groups), [groups]);
  // The months you've opened or folded yourself.
  const [picked, setPicked] = useKept<Record<string, boolean>>(name, {});
  const today = todayISO();
  return groups.map((g) => {
    const lines = () => g.rows.map((r, i) => (
      <ListLine key={r.id} id={r.id} day={dayMark(g.rows, i)} name={r.name} note={r.note} muted={r.muted} amount={r.show} more={r.more} onClick={r.onClick} />
    ));
    if (g.key === 'pending') return <ListGroup key={g.key} title="Pending" total={total?.(g.rows, false)}>{lines()}</ListGroup>;
    const open = picked[g.key] ?? first.has(g.key);
    return (
      <ListGroup key={g.key} days title={monthTitle(g.key, today)} total={total?.(g.rows, open)}
        open={open} onToggle={() => setPicked({ ...picked, [g.key]: !open })}>{open && lines()}</ListGroup>
    );
  });
}
