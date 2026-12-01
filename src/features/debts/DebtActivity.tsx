import { addDays, fmtShort, todayISO } from '../../core/dates';
import { cash } from '../../core/money';
import type { Debt } from '../../core/types';
import { cleanDescription } from '../insights/logic/spending';
import { useBudget } from '../../state/store';
import { Disclosure, ShortList } from '../../ui/components';
import { paydayHistory, paymentRows, type PaymentRow } from './logic/activity';
import { DateRow } from '../../ui/DetailParts';

/** What a payment row's status line says. */
function stateOf(r: PaymentRow): string {
  if (r.state === 'pending') return 'Pending';
  if (r.state === 'received') return r.on && r.on !== r.date ? `Received ${fmtShort(r.on)}` : 'Received';
  if (r.counted) return r.counted === r.amount ? 'Taken off what’s owed' : `${cash(r.amount - r.counted)} planned, ${cash(r.counted)} extra taken off`;
  return '';
}

/** Payments to a debt: from your bank (pending until the card shows them) and any the card shows from elsewhere. */
export function DebtPayments({ debt: d, linked }: { debt: Debt; linked: boolean }) {
  const { budget } = useBudget();
  const rows = paymentRows(d, linked, todayISO());
  if (!rows.length) return null;
  const name = (id: string) => budget.accounts.find((a) => a.id === id)?.name ?? 'your bank';
  const pending = rows.filter((r) => r.state === 'pending').length;
  return (
    <Disclosure title="Payments" meta={`${pending ? `${pending} pending · ` : ''}latest ${fmtShort(rows[0].date)}`}>
      <ShortList>
        {rows.map((r, i) => (
          <DateRow key={`${r.date}-${i}`} pending={r.state === 'pending'} date={fmtShort(r.date)}
            title={r.from ? `From ${name(r.from)}` : cleanDescription(r.description ?? 'Payment')} note={stateOf(r) || undefined} amount={cash(r.amount)} />
        ))}
      </ShortList>
    </Disclosure>
  );
}

/** What payday sent for a debt each pay (for a held debt, into the account that keeps it). */
export function DebtPaydayHistory({ debt: d }: { debt: Debt }) {
  const { budget } = useBudget();
  const rows = paydayHistory(budget, d, todayISO());
  if (!rows.length) return null;
  const hold = budget.accounts.find((a) => a.id === d.holdAccountId)?.name;
  return (
    <Disclosure title="Payday history" meta={`last ${rows.length} pay${rows.length === 1 ? '' : 's'}`}>
      <ShortList>
        {rows.map((r) => <DateRow key={r.start} date={fmtShort(r.start)} title={hold ? `Into ${hold}` : 'Sent'} amount={cash(r.amount)} />)}
      </ShortList>
    </Disclosure>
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
