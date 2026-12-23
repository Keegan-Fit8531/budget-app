import { useMemo } from 'react';
import { money } from '../core/money';
import type { Txn } from '../core/types';
import { shopMap } from '../features/insights/logic/spending';
import { useBudget } from '../state/store';
import { MonthList, type ShownRow } from './MonthList';
import { categoryOf, spentIn, txnRows, type TxnRow } from './txnList';

const NONE: Txn[] = [];
/** "spent $42.50" on an open month, only the amount on a folded one. */
const spent = (rows: readonly TxnRow[], open: boolean) => { const c = spentIn(rows); return c > 0 ? `${open ? 'spent ' : ''}${money(c)}` : undefined; };

/** An account's or a card's transactions by month, like a bank statement. A tap on a row shows its category and the bank's whole text. */
export function TransactionList({ items, pending = NONE }: { items: Txn[]; pending?: Txn[] }) {
  const { budget } = useBudget();
  const { accounts } = budget;
  const mine = useMemo(() => shopMap(budget), [budget]);
  const rows = useMemo(() => txnRows({ accounts }, items, pending).map((r): TxnRow & ShownRow => {
    const category = () => categoryOf(r, mine);
    return {
      ...r, muted: r.moved, show: r.amount > 0 ? `+${money(r.amount)}` : money(-r.amount),
      words: () => [r.txn.merchant, r.txn.description, category()].join(' '),
      more: () => [category(), r.txn.description].filter(Boolean).join(' · '),
    };
  }), [accounts, items, pending, mine]);
  return <MonthList rows={rows} what="transactions" total={spent} />;
}
