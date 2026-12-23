import { useState } from 'react';
import { centsToInput, cash, parseMoney } from '../../core/money';
import { balanceToday } from '../../engine/balances/estimate';
import { fmtShort, todayISO } from '../../core/dates';
import { setBalance } from './logic/history';
import { newId, useBudget } from '../../state/store';
import type { Account } from '../../core/types';
import { AccountPayday } from './Deposits';
import { OneOffCostForm } from './AccountHistory';
import { ModalFoot } from '../../ui/components';
import { TabsModal } from '../../ui/TabsModal';
import { useUnsaved } from '../../ui/unsaved';

export type AccountTab = 'balance' | 'cost' | 'payday';

/**
 * Everything you change on an account, in one pop-up with a tab for each: its balance, a one-off cost
 * paid from it, and what payday sends it (with the costs paid from it).
 */
export function AccountEditModal({ account: a, tab: first = 'balance', onClose }: { account: Account; tab?: AccountTab; onClose: () => void }) {
  const { budget } = useBudget();
  const entry = budget.balances?.[a.id];
  // Caller picks the tab (e.g. Payday split from the Planner); Accounts defaults to Balance.
  const [tab, setTab] = useState<AccountTab>(first);
  const tabs: { id: AccountTab; label: string }[] = [
    { id: 'balance', label: 'Balance' },
    ...(entry ? [{ id: 'cost' as const, label: 'One-off cost' }] : []),
    { id: 'payday', label: 'Payday split' },
  ];
  return (
    <TabsModal title={a.name} width={680} tabs={tabs} tab={tab} onTab={setTab} onClose={onClose}>
      {(close) => (
        <>
          {tab === 'balance' && <BalanceForm account={a} onDone={close} />}
          {tab === 'cost' && <OneOffCostForm account={a} onDone={close} />}
          {tab === 'payday' && <AccountPayday account={a} />}
        </>
      )}
    </TabsModal>
  );
}

/** What's in the account now, from your banking app. */
function BalanceForm({ account: a, onDone }: { account: Account; onDone: () => void }) {
  const { budget, update } = useBudget();
  const today = todayISO();
  const entry = budget.balances?.[a.id];
  const now = balanceToday(budget, a.id, today);
  const [text, setText] = useState(entry ? centsToInput(now ?? entry.amount) : '');
  const [err, setErr] = useState('');
  useUnsaved(text);
  function save() {
    const c = parseMoney(text);
    if (c === null) return setErr('Enter the balance, like 250.00');
    update((b) => { setBalance(b, a.id, c, today, newId()); return b; });
    onDone();
  }
  return (
    <>
      <label className="field">Balance right now
        <input inputMode="decimal" autoFocus value={text} placeholder="0.00" onChange={(e) => { setText(e.target.value); setErr(''); }} onKeyDown={(e) => e.key === 'Enter' && save()} />
      </label>
      <p className="small muted">
        {entry ? `Last entered: ${cash(entry.amount)} on ${fmtShort(entry.asOf)}.` : 'Enter what your banking app shows.'} Payments and paydays since are counted from here.
      </p>
      {err && <p className="error" role="alert">{err}</p>}
      <ModalFoot>
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn primary" onClick={save}>Save balance</button>
      </ModalFoot>
    </>
  );
}
