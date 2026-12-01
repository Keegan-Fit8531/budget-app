import { useState } from 'react';
import { fmtShort } from '../core/dates';
import { cash } from '../core/money';
import { CATEGORY_LABEL, categorizeTxn, cleanDescription, shopMap } from '../features/insights/logic/spending';
import { useBudget } from '../state/store';
import type { Txn } from '../core/types';
import { Disclosure } from '../ui/components';
import { ownTransfer } from '../engine/transfers';
import { DateRow } from '../ui/DetailParts';

/** Transactions from bank or card exports, latest first, each with the category it's counted in. */
export function TransactionList({ items, card, pending = [], first = 5 }: {
  items: Txn[]; card?: boolean;
  /** Not settled yet (today's card purchases): shown first, marked as pending. */
  pending?: Txn[];
  /** How many show before "Show more" (5, as every list in Details). */
  first?: number;
}) {
  const { budget } = useBudget();
  const mine = shopMap(budget);
  const [shown, setShown] = useState(first);
  if (!items.length && !pending.length) return null;
  const latest = [...pending.slice().reverse().map((t) => ({ ...t, pending: true })), ...items.slice().reverse().map((t) => ({ ...t, pending: false }))];
  return (
    <Disclosure title="Transactions" meta={items.length + pending.length}>
      <div>
      {latest.slice(0, shown).map((t, i) => { const own = ownTransfer(budget, t); return (
        <DateRow key={`${t.date}-${i}`} pending={t.pending} date={fmtShort(t.date)}
          title={own ? `${own.dir === 'to' ? 'To' : own.dir === 'from' ? 'From' : 'Moved:'} ${own.account.name}` : cleanDescription(t.description)}
          note={t.pending ? 'Pending' : own ? 'Between your accounts' : t.amount > 0 ? (card ? 'Payment' : 'Money in') : CATEGORY_LABEL[categorizeTxn(t, mine).category]}
          amount={t.amount > 0 ? `+${cash(t.amount)}` : `−${cash(-t.amount)}`} />
      ); })}
      </div>
      {latest.length > shown && <button className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setShown(shown + 10)}>Show {Math.min(10, latest.length - shown)} more</button>}
    </Disclosure>
  );
}
