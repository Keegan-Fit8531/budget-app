import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../ui/Icon';
import { Modal } from '../../ui/components';
import { ItemModal } from '../../shared/ItemModal';
import { fmtShort } from '../../core/dates';
import { planFor } from '../../engine/plan';
import { PayNav, useViewPeriod } from '../../state/period';
import { cash } from '../../core/money';
import { nextColor } from '../../core/colors';
import { newId, useBudget } from '../../state/store';
import type { Account, Item } from '../../core/types';
import { AccountSection } from './AccountSection';

/**
 * Deposits: what each payday sends to each account, and the costs paid from each, in a pop-up over
 * Accounts. Opens on one account when given its id.
 */
export function DepositsModal({ openId, onClose }: { openId?: string; onClose: () => void }) {
  const { budget, update } = useBudget();
  const [open, setOpen] = useState<string | null>(openId ?? null);
  const [modal, setModal] = useState<{ item?: Item; accountId?: string } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  useEffect(() => { if (openId) setOpen(openId); }, [openId]);
  // The account it opened on is scrolled into view once its details have opened.
  useEffect(() => {
    if (!openId) return;
    const t = setTimeout(() => document.getElementById(`dep-${openId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, [openId]);

  const { period } = useViewPeriod();
  const plan = planFor(budget, period);

  function addAccount() {
    const id = newId();
    update((b) => {
      b.accounts.push({ id, name: 'New account', kind: 'bank', color: nextColor(b.accounts.map((x) => x.color)), groupId: b.groups[0]?.id ?? '' });
      b.split.push({ accountId: id, amount: 0 });
      return b;
    });
    setOpen(id);
  }

  // Debts and savings goals are managed in their own tabs.
  const managed = new Set([...(budget.debts ?? []).map((d) => d.accountId), ...(budget.savings ?? []).map((g) => g.accountId)]);
  // A goal's account that costs have been moved to is listed too, so they can be changed or moved back.
  const shown = budget.accounts.filter((a) => (!managed.has(a.id) || budget.items.some((i) => i.accountId === a.id)) && (showArchived || !a.archived));
  const total = shown.filter((a) => !a.archived && a.id !== budget.settings.payAccountId)
    .reduce((t, a) => t + (plan.accounts.find((p) => p.account.id === a.id)?.funded ?? 0), 0);

  return (
    <Modal title="Payday split" sub={`${cash(total)} on ${fmtShort(period.start)}`} onClose={onClose} className="wide" history={false}
      actions={<button className="btn small" onClick={addAccount}><Icon name="plus" size={16} /> Account</button>}>
      <PayNav compact />
      <div className="stack gap-8">
        {shown.map((a) => (
          <AccountSection key={a.id} account={a} open={open === a.id}
            onToggle={() => setOpen(open === a.id ? null : a.id)}
            periodNeed={plan.accounts.find((p) => p.account.id === a.id)?.need ?? 0}
            periodSends={plan.accounts.find((p) => p.account.id === a.id)?.funded ?? 0}
            periodDays={period.days}
            onEditItem={(item) => setModal({ item })}
            onAddItem={() => setModal({ accountId: a.id })} />
        ))}
      </div>
      <p className="note">Cards and Afterpay are set in <a href="#/debts">Debts</a>, goals in <a href="#/savings">Savings</a>.</p>
      {budget.accounts.some((a) => a.archived && !managed.has(a.id)) && (
        <button className="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setShowArchived(!showArchived)}>
          {showArchived ? 'Hide archived' : 'Show archived accounts'}
        </button>
      )}
      {modal && createPortal(<ItemModal item={modal.item} accountId={modal.accountId} onClose={() => setModal(null)} />, document.body)}
    </Modal>
  );
}

/** One account's payday amount and costs, on its own (a tab in the account's pop-up on Accounts). */
export function AccountPayday({ account: a }: { account: Account }) {
  const { budget } = useBudget();
  const { period } = useViewPeriod();
  const plan = planFor(budget, period);
  const [modal, setModal] = useState<{ item?: Item; accountId?: string } | null>(null);
  const line = plan.accounts.find((p) => p.account.id === a.id);
  return (
    <>
      <PayNav compact />
      <AccountSection account={a} open bare onToggle={() => undefined} periodNeed={line?.need ?? 0} periodSends={line?.funded ?? 0} periodDays={period.days}
        onEditItem={(item) => setModal({ item })} onAddItem={() => setModal({ accountId: a.id })} />
      {modal && createPortal(<ItemModal item={modal.item} accountId={modal.accountId} onClose={() => setModal(null)} />, document.body)}
    </>
  );
}

