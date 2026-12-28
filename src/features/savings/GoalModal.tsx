import { useState } from 'react';
import { dateError, todayISO } from '../../core/dates';
import { centsToInput, parseMoney } from '../../core/money';
import { addAccountFor } from '../../engine/newAccount';
import { isKiwiSaver, recordReading } from './logic/kiwisaver';
import { typeWallet, walletParts } from './logic/wallet';
import { accountChoices } from '../../shared/accountChoices';
import { bankSync } from '../../services/bank/bank';
import { newId, useBudget } from '../../state/store';
import type { SavingsGoal } from '../../core/types';
import { Modal, ModalFoot } from '../../ui/components';
import { useChanged } from '../../ui/unsaved';
import { askConfirm } from '../../ui/confirm';
import { NumberInput } from '../../ui/NumberInput';

/** Add a goal, or (`embedded`) its Goal tab in GoalEditModal. */
export function GoalModal({ goal, onClose, embedded }: { goal?: SavingsGoal; onClose: () => void; embedded?: boolean }) {
  const { budget, update } = useBudget();
  const today = todayISO();
  const usedByGoals = new Set((budget.savings ?? []).filter((g) => g.id !== goal?.id).map((g) => g.accountId));
  const debtAccounts = new Set((budget.debts ?? []).map((d) => d.accountId));
  const options = accountChoices(budget, goal?.accountId, (a) => a.id !== budget.settings.payAccountId && !debtAccounts.has(a.id) && !usedByGoals.has(a.id));
  const [name, setName] = useState(goal?.name ?? '');
  const [accountId, setAccountId] = useState(goal?.accountId ?? 'new');
  // The bank connection fills in the fund. Its wallet is typed in here until the bank sends that too.
  const hasWallet = !!goal?.bankBalance && !goal.wallet?.from && !isKiwiSaver(goal) && bankSync(budget, `saving:${goal.id}`).linked;
  const parts = goal && hasWallet ? walletParts(goal) : { fund: goal?.balance ?? 0, wallet: 0 };
  const [balance, setBalance] = useState(goal ? centsToInput(parts.fund) : '');
  const [wallet, setWallet] = useState(parts.wallet ? centsToInput(parts.wallet) : '');
  const [target, setTarget] = useState(goal?.target !== undefined ? centsToInput(goal.target) : '');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [other, setOther] = useState(goal?.otherPerPay ? centsToInput(goal.otherPerPay) : '');
  const [note, setNote] = useState(goal?.note ?? '');
  const [kiwi, setKiwi] = useState(goal ? isKiwiSaver(goal) : false);
  const [err, setErr] = useState('');
  const dirty = useChanged({ name, accountId, balance, wallet, target, targetDate, other, note, kiwi });

  function save() {
    if (!name.trim()) return setErr('Enter a name.');
    const fund = balance.trim() === '' ? 0 : parseMoney(balance);
    const cash = wallet.trim() === '' ? 0 : parseMoney(wallet);
    const tgt = target.trim() === '' ? undefined : parseMoney(target);
    const oth = other.trim() === '' ? undefined : parseMoney(other);
    if (fund === null || fund < 0) return setErr('Check the amount saved.');
    if (cash === null || cash < 0) return setErr('Check the amount in its wallet.');
    const bal = fund + cash;
    if (tgt === null || (tgt !== undefined && tgt <= 0)) return setErr('Check the target amount.');
    if (!kiwi && dateError(targetDate, true)) return setErr(dateError(targetDate, true));
    if (oth === null || (oth !== undefined && oth < 0)) return setErr('Check the other contributions.');
    update((b) => {
      b.savings = b.savings ?? [];
      let accId = accountId;
      if (accId === 'new') {
        accId = newId();
        addAccountFor(b, 'savings', accId, name.trim());
        if (!kiwi) b.split.push({ accountId: accId, amount: 0 });
      }
      // KiwiSaver is paid from your salary: payday sends it nothing, so an empty payday line goes.
      if (kiwi) b.split = b.split.filter((l) => l.accountId !== accId || l.amount !== 0 || (l.mode ?? 'fixed') !== 'fixed' || l.auto);
      const balanceChanged = !goal || goal.balance !== bal;
      // Keep everything the form doesn't edit (costs, money added…) from the saved goal.
      const existing = goal ? b.savings.find((x) => x.id === goal.id) : undefined;
      const next: SavingsGoal = {
        ...existing,
        id: goal?.id ?? newId(), name: name.trim(), accountId: accId, balance: bal,
        asOf: balanceChanged ? today : goal!.asOf, target: tgt, targetDate: targetDate || undefined,
        otherPerPay: kiwi ? undefined : oth || undefined, note: note.trim() || undefined,
        kiwisaver: kiwi === /kiwi\s?saver/i.test(name.trim()) ? undefined : kiwi,
      };
      if (kiwi) {
        next.targetDate = undefined;
        // Its balance over time is its history of gains and losses.
        if (balanceChanged || !next.readings?.length) recordReading(next, { date: next.asOf, balance: bal });
      }
      // A wallet is kept as its own figure, so the next bank sync adds it to the fund's.
      if ((fund !== parts.fund || cash !== parts.wallet) && (cash || parts.wallet || goal?.wallet)) typeWallet(next, fund, cash, today);
      const i = b.savings.findIndex((x) => x.id === next.id);
      if (i >= 0) b.savings[i] = next; else b.savings.push(next);
      return b;
    }, goal ? undefined : { say: `${name.trim()} added` });
    onClose();
  }
  async function remove() {
    if (!goal || !await askConfirm({ title: `Remove the ${goal.name} goal?`, text: 'The account stays in your payday split.', yes: 'Remove goal', danger: true })) return;
    update((b) => ({ ...b, savings: (b.savings ?? []).filter((x) => x.id !== goal.id) }), { say: `${goal.name} removed` });
    onClose();
  }

  return (
    <Modal title={goal ? goal.name : 'Add a savings goal'} onClose={onClose} inline={embedded} dirty={dirty}>
      <label className="field">Name
        <input autoFocus={!goal} value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} placeholder="Emergency fund" />
      </label>
      <label className="field">Saved in
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="new">A new account</option>
          {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={kiwi} onChange={(e) => setKiwi(e.target.checked)} />
        <span>KiwiSaver: taken from my pay, and I can’t add to it or take it out</span>
      </label>
      <div className="form-grid">
        <label className="field">{kiwi ? 'Balance' : hasWallet ? 'In the fund (from the bank)' : 'Saved so far'}
          <NumberInput value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0.00" />
        </label>
        {hasWallet && !kiwi && (
          <label className="field">In its wallet
            <NumberInput value={wallet} onChange={(e) => setWallet(e.target.value)} placeholder="0.00" />
          </label>
        )}
        <label className="field">Target (optional)
          <NumberInput value={target} onChange={(e) => setTarget(e.target.value)} placeholder="20,000.00" />
        </label>
        {!kiwi && (
          <>
            <label className="field">Target date (optional)
              <input type="date" value={targetDate} onChange={(e) => { setTargetDate(e.target.value); setErr(''); }} />
            </label>
            <label className="field">Others add each pay (optional)
              <NumberInput value={other} onChange={(e) => setOther(e.target.value)} placeholder="e.g. a partner's share" />
            </label>
          </>
        )}
      </div>
      <label className="field">Note (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {targetDate && targetDate <= today && <p className="small muted">That target date has passed, so nothing more is planned for this goal. Pick a later date to keep saving towards it.</p>}
      <p className="small muted">{kiwi
        ? 'Payday sends it nothing. Each balance you enter (or the bank connection brings in) is kept, to chart its gains and losses.'
        : hasWallet ? 'The bank sends what’s in the fund. Type in what’s in its wallet and the two are added together. Once the bank sends the wallet too, it updates by itself.'
        : 'Update "saved so far" whenever you check your balance. Investment fund returns aren\'t predicted.'}</p>
      <ModalFoot error={err} remove={goal && <button className="btn ghost danger" onClick={remove}>Remove goal</button>}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>{goal ? 'Save' : 'Add'}</button>
      </ModalFoot>
    </Modal>
  );
}
