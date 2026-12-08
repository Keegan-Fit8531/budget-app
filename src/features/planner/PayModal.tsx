import { Modal, ModalFoot } from '../../ui/components';
import { DraftInput } from '../../ui/DraftInput';
import { fmtShort, todayISO } from '../../core/dates';
import { amountError, cash, centsToInput, parseMoney } from '../../core/money';
import type { Period } from '../../engine/periods';
import { PaySettings } from '../../shared/PaySettings';
import { useBudget } from '../../state/store';
import { recordPay } from './logic/thisPay';

/**
 * Everything about this pay, from the payday band's edit button: what's left and Put it to work (Optimise), what
 * this pay brought in (typed, or empty for the expected pay), then the pay settings Settings has too. Each saves as it's left; payslips come in through Add.
 */
export function PayModal({ period, estimateWhy, left, onClose }: {
  period: Period; estimateWhy?: string; onClose: () => void;
  /** What's left and the button that opens Optimise ("Put it to work"), when there's something to do with it. */
  left?: { amount: string; action: string; open: () => void };
}) {
  const { budget, update } = useBudget();
  const actual = budget.payActuals[period.start];
  const expected = budget.settings.expectedPay;
  const slip = budget.payslips?.[period.start];
  function save(text: string) {
    const cleared = text.trim() === '';
    const c = cleared ? null : parseMoney(text);
    if (!cleared && (c === null || c < 0)) return; // the box's check keeps this out and says why
    update((b) => { recordPay(b, period, c, todayISO()); return b; });
  }
  return (
    <Modal title="This pay" onClose={onClose}>
      {(close) => (
        <>
          {left && (
            <section className="stack gap-8">
              <h3 className="h3">What's left</h3>
              <div className="between gap-12">
                <span className="small muted">{left.amount} left after your plan. Send it to savings or a debt.</span>
                <button className="btn small" onClick={left.open}>{left.action}</button>
              </div>
            </section>
          )}
          <section className="stack gap-8" style={left ? { borderTop: '1px solid var(--line)', paddingTop: 'var(--s-4)' } : undefined}>
            <h3 className="h3">This pay, {fmtShort(period.start)}</h3>
            <label className="field">{slip ? 'Pay received (from your payslip)' : 'Pay received'}
              <DraftInput inputMode="decimal" value={actual !== undefined ? centsToInput(actual) : ''} placeholder={centsToInput(expected)}
                check={(t) => (t.trim() === '' ? '' : amountError(parseMoney(t), true))} onCommit={save} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            </label>
            <p className="small muted">
              {actual !== undefined ? `Planned on ${cash(actual)}. Empty it to plan on the expected ${cash(expected)} again.` : estimateWhy ? `${estimateWhy} Use Add → Upload a document.` : `Planned on the expected ${cash(expected)} until it's in. A payslip fills this in: Add → Upload a document.`}
            </p>
          </section>
          <section className="stack gap-12" style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--s-4)' }}>
            <h3 className="h3">Every pay</h3>
            <PaySettings />
          </section>
          <ModalFoot>
            <button className="btn primary" onClick={close}>Done</button>
          </ModalFoot>
        </>
      )}
    </Modal>
  );
}
