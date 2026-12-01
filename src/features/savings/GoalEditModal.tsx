import { useState } from 'react';
import { Modal } from '../../ui/components';
import { PaydayControl } from '../../shared/PaydayControl';
import { useViewPeriod } from '../../state/period';
import { planFor } from '../../engine/plan';
import { useBudget } from '../../state/store';
import type { SavingsGoal } from '../../core/types';
import { GoalModal } from './GoalModal';
import { GoalGifts } from './GoalGifts';
import { KiwiBalanceModal } from './KiwiSaver';
import { isKiwiSaver } from './logic/kiwisaver';

export type GoalTab = 'goal' | 'payday' | 'money' | 'balance';

/**
 * Everything you change on a savings goal, in one pop-up with a tab for each (as an account's and a
 * debt's): the goal itself, what payday sends it, money in and out. KiwiSaver: a balance, and the goal.
 */
export function GoalEditModal({ goal: g, tab: first, onClose }: { goal: SavingsGoal; tab?: GoalTab; onClose: () => void }) {
  const { budget } = useBudget();
  const { period } = useViewPeriod();
  const kiwi = isKiwiSaver(g);
  const tabs: { id: GoalTab; label: string }[] = kiwi
    ? [{ id: 'balance', label: 'Add a balance' }, { id: 'goal', label: 'Details' }]
    : [{ id: 'goal', label: 'Goal' }, { id: 'payday', label: 'Payday split' }, { id: 'money', label: 'Money in and out' }];
  const [tab, setTab] = useState<GoalTab>(first ?? tabs[0].id);
  const funded = planFor(budget, period).accounts.find((a) => a.account.id === g.accountId);
  return (
    <Modal title={g.name} width={640} className="pinned" onClose={onClose}>
      {(close) => (
        <>
          <div className="modal-tabs">
            <div className="seg fill" role="tablist" aria-label={`${g.name}: what to change`}>
              {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
            </div>
          </div>
          <div role="tabpanel" className="stack gap-16">
            {tab === 'goal' && <GoalModal goal={g} embedded onClose={close} />}
            {tab === 'balance' && <KiwiBalanceModal goal={g} embedded onClose={close} />}
            {tab === 'payday' && (
              <PaydayControl accountId={g.accountId} sends={funded?.funded ?? 0} needs={funded?.need ?? 0}
                autoLabel="Send what's needed to hit the target date"
                autoHint={g.target && g.targetDate ? 'Works out the per-pay amount from your target and date.' : 'Needs a target and a target date.'} />
            )}
            {tab === 'money' && <GoalGifts goal={g} />}
          </div>
        </>
      )}
    </Modal>
  );
}
