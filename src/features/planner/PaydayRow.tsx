import { useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtShort, monthName } from '../../core/dates';
import { cash, money } from '../../core/money';
import type { Budget, Cents, Item } from '../../core/types';
import type { AccountPlan } from '../../engine/plan';
import { ItemModal } from '../../shared/ItemModal';
import { AccIcon, Dot, Modal } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { ListGroup, ListLine } from '../../ui/List';
import type { AccountTab } from '../accounts/AccountEdit';
import { splitRow, type PlannerView } from './logic/splitRow';
import { setForThisPay } from './logic/thisPay';
import { ThisPayEdit } from './ThisPayEdit';

/**
 * One account in the Planner's payday split: its name, what it ends the pay with (red when it's short) and what payday
 * sends it. A tap opens the rest: the sum behind the amount, each cost this pay (a tap opens it), and changing this pay.
 */
export function PaydayRow({ budget, a, view, why, isOpen, onOpen, onClose, onEdit, onSetThisPay }: {
  budget: Budget;
  a: AccountPlan;
  view: PlannerView;
  /** Why this account is different this pay (the same notes as "What's different this pay"). */
  why: string[];
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** Open the account's settings on a tab (the page closes this pop-up first). */
  onEdit: (tab: AccountTab) => void;
  /** Set what payday sends it this pay only, or with null take that out (back to auto: `logic/thisPay.ts`). */
  onSetThisPay: (amount: Cents | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [cost, setCost] = useState<Item | null>(null);
  const { avg, split, longRun, known, v, period } = view;
  const { isPay, funded, says, madeOf, held, isDebt, isGoal, carry, costs } = splitRow(budget, a, view);
  const unknown = isPay && !known, bad = funded < 0 && !unknown ? 'neg' : undefined;
  const { account } = a, name = account.name;
  const per = split ? `, per ${split}` : '';
  return (
    <>
      <ListLine mark={<Dot color={account.color} />} name={name} amount={<span className={bad}>{unknown ? '—' : money(funded)}</span>} onClick={onOpen}
        note={<><span className={says.short ? 'neg' : undefined}>{says.text}</span>{held && `${says.text ? ' · ' : ''}in ${held.in} until ${held.until}`}</>} />
      {isOpen && (
        <Modal title={<span className="row nowrap min0"><AccIcon color={account.color} name={account.kind === 'external' ? 'send' : isPay ? 'wallet' : 'bank'} /><span className="clip">{name}</span></span>}
          sub={`${monthName(period.start)} pay · ${fmtShort(period.start)} – ${fmtShort(period.end)}`} onClose={() => { setEditing(false); onClose(); }}>
          <div className="stack gap-4">
            <span className="small muted">{isPay ? 'Left here after the plan' : longRun ? 'Sent on average' : 'Payday sends'}{per}</span>
            <b className={`fig ${bad ?? ''}`}>{unknown ? '—' : cash(funded)}</b>
            <span className="small muted">{madeOf}</span>
            {says.why && <span className={`small ${says.short ? 'neg' : 'muted'}`}>{says.why}</span>}
            {held && <span className="small muted">Held in {held.in} until {held.until}: send it to {name} on or after that day, not on payday.</span>}
            {a.usual !== undefined && a.usual !== a.funded && <span className="small muted">Adjusted this pay · usually {cash(a.usual)}</span>}
            {carry.amount !== 0 && (
              <span className={`small ${carry.amount < 0 ? 'neg' : 'muted'}`}>
                {carry.amount < 0 ? `Includes ${cash(-carry.amount, { whole: true })} the ${carry.from} pay left short` : `${cash(carry.amount, { whole: true })} left from ${carry.from} counted`}
              </span>
            )}
          </div>
          {/* A debt's payments are set on its own page. */}
          {!avg && !isPay && !isDebt && (editing
            ? <ThisPayEdit name={name} amount={a.funded} onSave={(c) => { onSetThisPay(c); setEditing(false); }} onCancel={() => setEditing(false)} />
            : (
              <div className="row wrap gap-8">
                <button type="button" className="btn small" onClick={() => setEditing(true)}><Icon name="edit" size={16} /> Change this pay</button>
                {setForThisPay(budget, period.start, account.id) && <button type="button" className="btn small" onClick={() => onSetThisPay(null)}>Back to auto</button>}
              </div>
            ))}

          {why.length > 0 && <div className="stack gap-4 small"><b>Different this pay</b>{why.map((w) => <span key={w}>{w}</span>)}</div>}

          {costs.length > 0 && (
            <div className="list">
              <ListGroup title={`${costs.length} cost${costs.length === 1 ? '' : 's'} this pay${per}`} total={money(v(a.need))}>
                {costs.map((r) => <ListLine key={r.key} name={r.name} note={r.note} amount={money(r.amount)} onClick={r.item && (() => setCost(r.item!))} />)}
              </ListGroup>
            </div>
          )}
          {costs.length === 0 && !isPay && !longRun && <p className="small muted">{account.kind === 'external' ? 'Sent on payday; no costs come out of it.' : 'No costs come out of this account this pay.'}</p>}

          {/* Where this account is set up. */}
          <div className="row wrap gap-8">
            {isDebt && <a className="btn small" href="#/debts"><Icon name="card" size={16} /> Debt and payment plans</a>}
            {isGoal && <a className="btn small" href="#/savings"><Icon name="piggy" size={16} /> Savings goal</a>}
            {(!isDebt && !isGoal || budget.items.some((i) => i.accountId === account.id)) && (
              <button type="button" className="btn small" onClick={() => onEdit('payday')}>
                <Icon name="edit" size={16} /> {isPay ? 'Account settings' : 'Account settings · Payday split'}
              </button>
            )}
            {!isDebt && !isGoal && !isPay && account.kind === 'bank' && (
              <button type="button" className="btn small" onClick={() => onEdit('balance')}>
                <Icon name="wallet" size={16} /> {budget.balances?.[account.id] ? 'Update balance' : 'Enter balance'}
              </button>
            )}
          </div>
        </Modal>
      )}
      {cost && createPortal(<ItemModal item={cost} onClose={() => setCost(null)} />, document.body)}
    </>
  );
}
