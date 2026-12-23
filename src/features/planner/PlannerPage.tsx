import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { applyBalance } from '../../engine/rebalance';
import { PartsBar } from '../../ui/PartsBar';
import { AccountEditModal, type AccountTab } from '../accounts/AccountEdit';
import { WeeksView } from './WeeksView';
import { PaydayRow } from './PaydayRow';
import { PayNotes } from './PayNotes';
import { DueList } from './DueList';
import { ShortAlert } from './ShortAlert';
import { PayNav, useViewPeriod, ViewModes } from '../../state/period';
import { clearOptimiseUndo, OptimiseModal, readOptimiseUndo, type OptimiseUndo } from './OptimiseModal';
import { undoAllocation } from './logic/allocate';
import { resetPay, setThisPay as setPayAmount } from './logic/thisPay';
import { modesChangedIn, rememberModes, takeModes } from './logic/modeMemory';
import { leftShare, payParts, plannerFigures, type LastBalance } from './logic/plannerFigures';
import { PayBand } from './PayBand';
import { PayModal } from './PayModal';
import { SoFarDetail, soFarBand } from './SoFar';
import { paySoFar } from './logic/soFar';
import type { PlannerView } from './logic/splitRow';
import { Disclosure } from '../../ui/components';
import { fmtShort, todayISO } from '../../core/dates';
import { cash, moneyParts } from '../../core/money';
import { useBudget } from '../../state/store';
import type { Cents } from '../../core/types';

export function PlannerPage() {
  const { budget, update } = useBudget();
  const today = todayISO();
  const { period, mode } = useViewPeriod();
  // The account in the payday split whose pop-up is open.
  const [openCard, setOpenCard] = useState<string | null>(null);
  // A payslip or other document being read (the same flow as the Add button), and the pay to show once it's saved.
  // Last "Balance this pay": what changed and why, plus what to restore on Undo.
  const [optimiseOpen, setOptimiseOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  // The account whose amount for this pay only is being changed in "What's different this pay".
  const [adjEdit, setAdjEdit] = useState<string | null>(null);
  const [optUndo, setOptUndo] = useState<OptimiseUndo | null>(() => readOptimiseUndo());
  // Undo puts back only what Optimise changed, so anything you've edited since stays.
  function undoOptimise() {
    if (!optUndo) return;
    update((b) => { undoAllocation(b, optUndo); return b; }, { say: 'Undone' });
    clearOptimiseUndo(); setOptUndo(null);
  }
  const [balanced, setBalanced] = useState<LastBalance | null>(null);
  // Account settings opened from an account's pop-up in the payday split (its Payday split tab).
  const [editAccount, setEditAccount] = useState<{ id: string; tab: AccountTab } | null>(null);

  // Everything shown for this pay and view (logic/plannerFigures.ts); the page only draws it.
  const fig = useMemo(() => plannerFigures(budget, period, mode, today, balanced), [budget, period, mode, today, balanced]);
  const {
    plan, isCurrent, avg, split, spanDays, v, estimated, known, estimateWhy, notes, usualTotal, totalBudgeted, leftover,
    shorts, cards, slices, upcoming, pending, needsBalance, adjustments, byHand, canOptimise, extrasHere, autoHere, passedNote, notBalancedWhy,
  } = fig;
  const parts = moneyParts(leftover);
  const splitParts = moneyParts(totalBudgeted);
  const thisPay = budget.overrides?.[period.start] ?? {};
  const shortAccounts = pending.shortAccounts;
  // How amounts are shown, for each account in the payday split.
  const view: PlannerView = { avg, split: mode === 'week' || mode === 'fortnight' ? mode : undefined, longRun: fig.longRun, known, v, leftover, planned: fig.planned, period, today };
  const undoHere = optUndo?.periodStart === period.start ? optUndo : null;
  const canReset = adjustments.length > 0 || modesChangedIn(period.start);
  const balanceOffered = !avg && known && !autoHere && needsBalance;
  // The pay you're in, once payday has split it: the top card says where you stand now (logic/soFar.ts), with payday's plan behind a tap.
  const now = useMemo(() => (!avg && isCurrent && fig.paydayEnded ? paySoFar(budget, today) : null), [avg, isCurrent, fig.paydayEnded, budget, today]);
  const band = now ? soFarBand(now) : null;
  // Payday's split cards can't take a change now, so only one you made yourself is spoken about (to make as a transfer).
  const showBalance = !avg && known && (now ? byHand.length > 0 : autoHere ? plan.leftover < 0 : needsBalance || byHand.length > 0);
  // Balance this pay changes what payday sends, so it's not offered once payday has sent it: the moves in So far cover what's short.
  const askBalance = needsBalance && !now;
  const share = !avg && known ? leftShare(leftover, v(plan.pay)) : 0;

  /** Set (or with null, remove: back to auto) an account's amount for this pay only. */
  function setThisPay(id: string, amount: Cents | null) {
    update((b) => { setPayAmount(b, period.start, id, amount); return b; });
    setAdjEdit(null);
  }

  function balanceThisPay() {
    // Builds on what's there (your own one-pay changes stay), so it also works as Re-balance.
    // `pending` is the same calculation, already done for this budget and pay.
    const result = pending;
    // Remember the payday amounts balancing changed (e.g. Fixed → Level amount), so Reset to defaults can put them back.
    if (result.toSteady.length) rememberModes(period.start, result.toSteady);
    update((b) => { applyBalance(b, period, result); return b; });
    const earlier = balanced?.periodStart === period.start ? balanced.result.changes.filter((c) => !result.changes.some((x) => x.accountId === c.accountId)) : [];
    setBalanced({ periodStart: period.start, result: { ...result, changes: [...earlier, ...result.changes], toSteady: [...(balanced?.periodStart === period.start ? balanced.result.toSteady : []), ...result.toSteady] } });
  }
  /** Back to defaults for this pay: no one-pay adjustments, and payday amounts balancing changed put back. */
  function resetToDefaults() {
    const modes = takeModes(period.start);
    update((b) => { resetPay(b, period.start, modes); return b; });
    setBalanced(null);
    // Reset removes this pay's one-pay changes, Optimise's included, so there's nothing left to undo.
    if (optUndo?.periodStart === period.start) { clearOptimiseUndo(); setOptUndo(null); }
  }

  // One bar of the groups; Insights has them against the budgeting rule, and by account.
  const whereBar = (
    <div className="stack gap-8">
      <div className="between">
        <span className="small muted">{split ? `Where this pay goes, per ${mode}` : mode === 'month' ? 'Where pay goes, per month' : mode === 'year' ? 'Where pay goes over a year' : 'Where this pay goes'}</span>
        <a href="#/insights" className="btn small ghost">Insights</a>
      </div>
      <PartsBar parts={payParts(slices, known ? leftover : 0)} label="Where this pay goes, by group, and what's left" keyed />
    </div>
  );

  return (
    <>
      <PayNav><ViewModes /></PayNav>

      {/* One card: the payday band (what's left and its share of the pay; the pay, its edit button and what's budgeted),
          then where the pay goes, anything to do and What's different (PayBand.tsx, pages.css → Planner).
          The pay you're in, after payday: what's spare now and the days left instead, then So far (SoFar.tsx). */}
      <section className="card stack gap-16 planner-hero">
        <PayBand
          label={band ? band.label : !known ? 'Total budgeted' : split
            ? `Left after plan, per ${mode} · this pay's ${period.days} days are ${(period.days / spanDays).toFixed(1)} ${mode}s`
            : mode === 'month' ? 'Left after plan, per month (average of the next 12 pays)'
            : mode === 'year' ? 'Left after plan over the next 12 pays'
            : 'Left after your plan'}
          main={band ? band.main : known ? parts.main : splitParts.main} cents={band ? band.cents : known ? parts.cents : splitParts.cents}
          // Short: the big number says by how much, so this is the one thing to do (or nothing, when the box
          // below offers Balance this pay). Insights shows where the pay goes against the budgeting rule.
          note={now ? <span className="pay-band-label">After what’s still to come before payday</span>
            : !known ? <span className="pay-band-label">Add your pay to see what’s left.</span>
            : plan.leftover < 0 && !balanceOffered && <a href="#/insights" className="btn small" style={{ alignSelf: 'flex-start' }}>See what to cut</a>}
          used={!avg && !now && undoHere && (
            <div className="stack gap-8">
              <p className="pay-band-label">Put to work ({undoHere.label}).</p>
              <span className="row gap-8">
                <button className="btn small" onClick={() => setOptimiseOpen(true)}>Edit</button>
                <button className="btn small" onClick={undoOptimise}>Undo</button>
              </span>
            </div>
          )}
          ring={band ? band.ring : share > 0 ? { value: share / 100, big: `${share}%`, small: 'of pay', label: `${share}% of the pay left` } : undefined}
          second={band ? band.next : { label: 'Budgeted', value: cash(totalBudgeted) }}
          payLabel={plan.payIsActual ? 'Pay received' : estimated ? 'Expected pay' : 'Pay'} pay={known ? cash(v(plan.pay)) : 'Not in yet'}
          onEdit={() => setPayOpen(true)} />

        {/* The pay you're in: bills paid and to come, and what's short with the move that covers it; payday's plan behind a tap. */}
        {now && <SoFarDetail now={now} />}
        {now ? (
          <Disclosure ruled wide title="Payday's plan" meta={`${cash(plan.leftover)} left`} storageKey="paydays.planner.plan">
            <div className="stack gap-8">
              <span className="small muted">Payday sent {cash(totalBudgeted)} on {fmtShort(period.start)}, leaving {cash(plan.leftover)}{share > 0 ? ` (${share}% of the pay)` : ''}.</span>
              {whereBar}
            </div>
          </Disclosure>
        ) : whereBar}

        {/* Balancing is automatic, so it only speaks up when there's something left to do. */}
        {showBalance && (
          <div className={`${autoHere || plan.leftover < 0 ? 'alert' : 'tip'} small stack gap-8`} role="status">
            <span>
              {autoHere
                ? <><b>Every safe trim has been made.</b> The rest needs a bigger change, like lower rent or bills.</>
                : askBalance
                  ? <><b>{adjustments.length ? 'Needs re-balancing' : 'Not balanced yet'}.</b> {notBalancedWhy}{shortAccounts.length ? ` ${shortAccounts.map((x) => `${x.name} needs ${cash(x.short)} more`).join(' and ')}.` : ''}</>
                  : passedNote ?? 'Adjusted by hand for this pay.'}
            </span>
            {!autoHere && (askBalance || canReset) && (
              <span className="row wrap gap-8">
                {askBalance && <button className="btn small primary" onClick={balanceThisPay}>{adjustments.length ? 'Re-balance' : 'Balance this pay'}</button>}
                {canReset && <button className="btn small" onClick={resetToDefaults}>Reset to defaults</button>}
              </span>
            )}
            {!autoHere && askBalance && passedNote && <span>{passedNote}</span>}
          </div>
        )}

        {/* A detail, so it's behind a click; it opens by itself when the pay is short. */}
        {!avg && (notes.length > 0 || usualTotal > plan.pay) && (
          <PayNotes notes={notes} usualTotal={usualTotal} pay={plan.pay} short={plan.leftover < 0} thisPay={thisPay}
            adjEdit={adjEdit} setAdjEdit={setAdjEdit} saveAdj={setThisPay} resetAdj={(id) => setThisPay(id, null)} />
        )}
      </section>

      {!avg && !now && <ShortAlert budget={budget} shorts={shorts} period={period} />}

      <section className="card">
        <div className="card-head">
          <h2 className="h2">Payday split{split || mode === 'month' ? `, per ${mode}` : mode === 'year' ? ', over a year' : ''}</h2>
          <a href="#/accounts/deposits" className="btn small ghost">Edit</a>
        </div>

        {cards.length === 0 && <p className="note">Nothing is sent on from your pay yet. Use Add for a cost, a savings goal or a debt, and it shows here.</p>}
        <div className="list cols">
          {cards.map((a) => (
            <PaydayRow key={a.account.id} budget={budget} a={a} view={view}
              why={notes.find((n) => n.a.account.id === a.account.id)?.why ?? []}
              isOpen={openCard === a.account.id} onOpen={() => setOpenCard(a.account.id)} onClose={() => setOpenCard(null)}
              onSetThisPay={(amount) => setThisPay(a.account.id, amount)}
              onEdit={(tab) => { setOpenCard(null); setEditAccount({ id: a.account.id, tab }); }} />
          ))}
        </div>
      </section>

      {editAccount && (() => {
        const acc = budget.accounts.find((x) => x.id === editAccount.id);
        return acc ? createPortal(
          <AccountEditModal account={acc} tab={editAccount.tab} onClose={() => setEditAccount(null)} />,
          document.body,
        ) : null;
      })()}

      {!avg && (
        <div className="planner-lower two">
          <WeeksView budget={budget} period={period} plan={plan} />

          <DueList upcoming={upcoming} isCurrent={isCurrent} today={today} />
        </div>
      )}
      {payOpen && <PayModal period={period} estimateWhy={estimated ? estimateWhy : undefined} onClose={() => setPayOpen(false)}
        left={!avg && known && (canOptimise || undoHere || extrasHere) ? { amount: cash(plan.leftover), action: undoHere || extrasHere ? 'Change where it goes' : 'Put it to work', open: () => { setPayOpen(false); setOptimiseOpen(true); } } : undefined} />}
      {optimiseOpen && <OptimiseModal period={period} leftover={plan.leftover} previous={undoHere} onClose={() => setOptimiseOpen(false)} onApplied={(u) => setOptUndo(u)} />}
    </>
  );
}
