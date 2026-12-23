import { useMemo, useState } from 'react';
import { todayISO } from '../core/dates';
import { money } from '../core/money';
import type { Cents, Txn } from '../core/types';
import { shopMap, type ShopCategories } from '../features/insights/logic/spending';
import { useBudget } from '../state/store';
import { ListGroup, ListLine } from '../ui/List';
import { categoryOf, monthTitle, openMonths, spentIn, txnGroups, txnRows, txnSearch, type TxnRow } from './txnList';

/** A list longer than this has a search box. */
const SEARCH_OVER = 50;
const NONE: Txn[] = [];
const spent = (c: Cents) => c > 0 && `spent ${money(c)}`;

/** An account's or a card's transactions like a bank statement: what's pending, then a heading for each month that opens and folds. */
export function TransactionList({ items, pending = NONE }: { items: Txn[]; pending?: Txn[] }) {
  const { budget } = useBudget();
  const { accounts } = budget;
  const rows = useMemo(() => txnRows({ accounts }, items, pending), [accounts, items, pending]);
  const mine = useMemo(() => shopMap(budget), [budget]);
  const search = useMemo(() => txnSearch(rows, mine), [rows, mine]);
  const [typed, setTyped] = useState('');
  const found = useMemo(() => search(typed), [search, typed]);
  if (!rows.length) return null;
  const searching = found !== rows;
  return (
    <div className="list">
      {rows.length > SEARCH_OVER && (
        <input className="input" type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" aria-label="Search transactions"
          placeholder={`Search ${rows.length.toLocaleString('en-NZ')} transactions`} value={typed} onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); /* puts a phone's keyboard away */ }} />
      )}
      {searching && <ListGroup title={found.length ? `${found.length} found` : 'Nothing found'} total={spent(spentIn(found))} />}
      <Statement key={String(searching)} rows={found} mine={mine} />
    </div>
  );
}

function Statement({ rows, mine }: { rows: readonly TxnRow[]; mine: ShopCategories }) {
  const groups = useMemo(() => txnGroups(rows), [rows]);
  const first = useMemo(() => openMonths(groups), [groups]);
  // The months you've opened or folded yourself.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const today = todayISO();
  return groups.map((g) => {
    const lines = () => g.rows.map((r, i) => (
      <ListLine key={r.id} day={g.rows[i - 1]?.date === r.date ? '' : String(Number(r.date.slice(8)))} name={r.name} muted={r.moved}
        amount={r.amount > 0 ? `+${money(r.amount)}` : money(-r.amount)} more={() => [categoryOf(r, mine), r.txn.description].filter(Boolean).join(' · ')} />
    ));
    if (g.key === 'pending') return <ListGroup key={g.key} title="Pending" total={g.spent > 0 && money(g.spent)}>{lines()}</ListGroup>;
    const open = picked[g.key] ?? first.has(g.key);
    return (
      <ListGroup key={g.key} title={monthTitle(g.key, today)} total={open ? spent(g.spent) : g.spent > 0 && money(g.spent)}
        open={open} onToggle={() => setPicked({ ...picked, [g.key]: !open })}>{open && lines()}</ListGroup>
    );
  });
}
