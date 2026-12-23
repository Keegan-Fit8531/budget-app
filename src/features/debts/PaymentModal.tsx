import { useState } from 'react';
import { Icon } from '../../ui/Icon';
import { addDays, dateError, fmtShort, ordinal, todayISO } from '../../core/dates';
import { applyPayment, paymentError } from './logic/payments';
import { beforeStatement } from './logic/gem/gem';
import { debtPay, owed } from './logic/amounts';
import { debtSchedules } from './logic/schedule';
import { cash, centsToInput, parseMoney } from '../../core/money';
import { useBudget } from '../../state/store';
import type { Debt } from '../../core/types';
import { Modal, ModalFoot } from '../../ui/components';
import { NumberInput } from '../../ui/NumberInput';
import { useChanged } from '../../ui/unsaved';

/** Record money paid to a debt; it pays off whatever is due soonest first. */
export function PaymentModal({ debt, onClose, pick, embedded }: { debt: Debt; onClose: () => void; /** A "which debt" chooser, when opened from the Add button. */ pick?: React.ReactNode; embedded?: boolean }) {
  const { budget, update } = useBudget();
  const today = todayISO();
  const s = budget.settings;
  const [text, setText] = useState('');
  // Starts on today: the date decides which pay it counts in and, on a card with plan rules, which plan it pays.
  // This month's statement day, while it's still ahead, is one tap away.
  const [date, setDate] = useState(today);
  const stmtDay = debt.statementDay ? `${today.slice(0, 8)}${String(debt.statementDay).padStart(2, '0')}` : '';
  const [err, setErr] = useState('');
  const dirty = useChanged({ text, date });
  const amount = parseMoney(text);

  const due = debtSchedules(debt, s, debtPay(budget, debt)).flatMap((x) => x.payments).sort((a, b) => a.date.localeCompare(b.date));
  const total = owed(debt);
  const nextDate = due[0]?.date;
  const nextTotal = due.filter((p) => p.date === nextDate).reduce((t, p) => t + p.amount, 0);
  const within = (days: number) => due.filter((p) => p.date <= addDays(today, days)).reduce((t, p) => t + p.amount, 0);
  const quick = [
    nextDate ? { label: `Next due (${fmtShort(nextDate)})`, amount: nextTotal } : null,
    { label: 'Due in 15 days', amount: within(15) },
    { label: 'Due in 30 days', amount: within(30) },
    { label: 'All of it', amount: total },
  ].filter((q, i, arr): q is { label: string; amount: number } => !!q && q.amount > 0 && arr.findIndex((x) => x?.amount === q.amount) === i);

  const badDate = dateError(date);
  const preview = amount !== null && amount > 0 && !badDate ? applyPayment(structuredClone(debt), amount, s, date) : null;

  function save() {
    const problem = paymentError(amount, total, cash(total));
    if (problem || amount === null) return setErr(problem);
    if (badDate) return setErr(badDate);
    update((b) => {
      const d = (b.debts ?? []).find((x) => x.id === debt.id);
      if (d) applyPayment(d, amount, b.settings, date);
      return b;
    }, { say: `${cash(amount)} to ${debt.name} recorded` });
    onClose();
  }

  return (
    <Modal title={<>{debt.name}: record a payment</>} onClose={onClose} inline={embedded} dirty={dirty}>
      {pick}
      <p className="small muted">Pays off what's due soonest first, then the next due date, and so on. {cash(total)} owed.</p>
      <div className="row wrap gap-8">
        {quick.map((q) => (
          <button key={q.label} className="btn small" onClick={() => { setText(centsToInput(q.amount)); setErr(''); }}>
            {q.label}: {cash(q.amount)}
          </button>
        ))}
      </div>
      <div className="form-grid">
        <label className="field">Amount paid
          <NumberInput autoFocus value={text} placeholder="0.00" onChange={(e) => { setText(e.target.value); setErr(''); }} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <div className="stack gap-6">
          <label className="field">Date paid
            <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setErr(''); }} />
          </label>
          {stmtDay > today && date !== stmtDay && (
            <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setDate(stmtDay)}>Statement day, {fmtShort(stmtDay)}</button>
          )}
        </div>
      </div>
      {!badDate && beforeStatement(debt, date) && (
        <div className="tip small" role="status">
          <Icon name="info" />
          <span>That's before the statement on the {ordinal(debt.statementDay!)}, so it all goes on the oldest plan instead of being split, and the statement will still ask for this month's payment. Pay on or after the {ordinal(debt.statementDay!)}.</span>
        </div>
      )}
      {preview && (
        <div className="tip stack gap-6">
          <b>This pays off</b>
          {preview.applied.map((a, i) => (
            <div key={i} className="between small nowrap">
              <span>{a.planName} <span className="muted">· due {fmtShort(a.date)}{a.cleared ? '' : ' (part)'}</span></span>
              <b>{cash(a.amount)}</b>
            </div>
          ))}
          {preview.leftover > 0 && <span className="small">{cash(preview.leftover)} more than is scheduled — it comes off the balance.</span>}
          <span className="small muted">Left owing afterwards: {cash(Math.max(0, total - (amount ?? 0)))}</span>
        </div>
      )}
      <ModalFoot error={err}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>Record payment</button>
      </ModalFoot>
    </Modal>
  );
}
