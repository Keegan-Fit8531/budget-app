import { useMemo } from 'react';
import { addDays, fmtShort, todayISO } from '../../core/dates';
import { cash, money } from '../../core/money';
import type { Debt } from '../../core/types';
import { MonthList, type ShownRow } from '../../shared/MonthList';
import { txnName } from '../../shared/txnList';
import { useBudget } from '../../state/store';
import { ListLine } from '../../ui/List';
import { paydayHistory, paymentRows, type PaymentRow } from './logic/activity';
import { TRANSFER } from './logic/gem/cardPlans';

/** What became of a payment, behind a tap on its row. */
function stateOf(r: PaymentRow): string {
  if (r.state === 'pending') return 'Not on the card yet';
  if (r.state === 'received') return `Received ${fmtShort(r.on ?? r.date)}`;
  if (r.counted) return r.counted === r.amount ? 'Taken off what’s owed' : `${cash(r.amount - r.counted)} planned, ${cash(r.counted)} extra taken off`;
  return '';
}

/** "paid $120.00" on an open month. A card moving a purchase onto a plan isn't a payment, so it isn't counted. */
const paidIn = (rows: readonly ShownRow[], open: boolean) => { const c = rows.reduce((t, r) => (r.muted ? t : t + r.amount), 0); return c > 0 ? `${open ? 'paid ' : ''}${money(c)}` : undefined; };

/** Payments to a debt by month: from your bank (pending until the card shows them) and any the card shows from elsewhere. */
export function DebtPayments({ debt: d, linked }: { debt: Debt; linked: boolean }) {
  const { budget } = useBudget();
  const { accounts } = budget;
  const today = todayISO();
  const rows = useMemo(() => paymentRows(d, linked, today).map((r, i): ShownRow => {
    const state = stateOf(r);
    return {
      id: `${r.date}-${i}`, date: r.date, amount: r.amount, show: money(r.amount), pending: r.state === 'pending', muted: TRANSFER.test(r.description ?? ''),
      name: r.from ? `From ${accounts.find((a) => a.id === r.from)?.name ?? 'your bank'}` : txnName({ description: r.description ?? 'Payment' }),
      more: state ? () => state : undefined,
    };
  }), [d, linked, today, accounts]);
  return <MonthList rows={rows} what="payments" total={paidIn} />;
}

/** What payday sent for a debt each pay (for a held debt, into the account that keeps it), latest first. */
export function DebtPaydayHistory({ debt: d }: { debt: Debt }) {
  const { budget } = useBudget();
  const rows = paydayHistory(budget, d, todayISO());
  if (!rows.length) return null;
  const hold = budget.accounts.find((a) => a.id === d.holdAccountId)?.name;
  return (
    <div className="list">
      {rows.map((r) => <ListLine key={r.start} name={`${hold ? `Into ${hold}` : 'Sent'} ${fmtShort(r.start)}`} amount={money(r.amount)} />)}
    </div>
  );
}

/** What the latest statement asks for (Gem: what avoids interest), beside the app's own recommendation. */
export function StatementDueLine({ debt: d }: { debt: Debt }) {
  const due = d.statementDue;
  // Only until a few days after it's due (or a month on): an older statement's figure is out of date.
  if (!due || (due.by ? addDays(due.by, 3) : addDays(due.date, 35)) < todayISO()) return null;
  const parts = [
    due.avoidInterest !== undefined ? `${cash(due.avoidInterest)} to avoid interest` : null,
    due.minimum !== undefined ? `minimum ${cash(due.minimum)}` : null,
  ].filter(Boolean).join(' · ');
  return <p className="small muted"><b>{fmtShort(due.date)} statement:</b> {parts}{due.by ? `, due ${fmtShort(due.by)}` : ''}</p>;
}
