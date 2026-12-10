import { cash } from '../../core/money';
import type { Cents } from '../../core/types';
import { Disclosure, Dot } from '../../ui/components';
import type { PayNote } from './logic/plannerFigures';
import { ThisPayEdit } from './ThisPayEdit';

// ---------------------------------------------------------------------------------------------
// "What's different this pay" on the Planner: each account sending noticeably more or less than
// usual, and why (an extra week, a yearly or one-off cost, or an amount changed for this pay only),
// with Change / Back to auto for an amount set for this pay only. The notes come from
// `logic/plannerFigures.ts` → `payNotes`.
// ---------------------------------------------------------------------------------------------

export function PayNotes({ notes, usualTotal, pay, short, thisPay, adjEdit, setAdjEdit, saveAdj, resetAdj }: {
  notes: PayNote[];
  /** What a normal pay sends, all accounts together. */
  usualTotal: Cents;
  pay: Cents;
  /** The pay is short: the panel opens by itself. */
  short: boolean;
  /** Amounts set for this pay only, by account. */
  thisPay: Record<string, Cents>;
  /** The account whose amount for this pay is being changed. */
  adjEdit: string | null;
  setAdjEdit: (accountId: string | null) => void;
  saveAdj: (accountId: string, amount: Cents) => void;
  /** Remove an account's amount for this pay only. */
  resetAdj: (accountId: string) => void;
}) {
  return (
    <Disclosure ruled wide title="What's different this pay" meta={notes.length || undefined}
      storageKey="paydays.planner.notes" forceOpen={short}>
      <div className="notes-list">
        {notes.map((x) => (
          <div key={x.a.account.id} className="notes-row">
            <Dot color={x.a.account.color} />
            <span className="min0">
              <b>{x.a.account.name}</b>
              {x.why.map((w) => <span key={w} className="small muted block">{w}</span>)}
              {x.why.length === 0 && <span className="small muted block">Usually about {cash(x.usual, { whole: true })}</span>}
              {x.a.account.id in thisPay && adjEdit !== x.a.account.id && (
                <button className="btn link small" onClick={() => setAdjEdit(x.a.account.id)}>Change</button>
              )}
            </span>
            <span className="num right">
              <b>{cash(x.a.funded)}</b>
              {/* More or less than usual isn't good or bad, so it isn't green or red (those mean fine and short). */}
              {Math.abs(x.extra) > 2000 && <span className="small block muted">{x.extra > 0 ? '+' : '−'}{cash(Math.abs(x.extra), { whole: true })}</span>}
            </span>
            {adjEdit === x.a.account.id && (
              <div style={{ gridColumn: '2 / -1', marginTop: 6 }}>
                <ThisPayEdit name={x.a.account.name} amount={x.a.funded} onSave={(c) => saveAdj(x.a.account.id, c)} onCancel={() => setAdjEdit(null)}>
                  <button type="button" className="btn small" onClick={() => resetAdj(x.a.account.id)}>Back to auto</button>
                </ThisPayEdit>
              </div>
            )}
          </div>
        ))}
        {usualTotal > pay && (
          <span className="small muted">Even in a normal pay your budget is {cash(usualTotal - pay, { whole: true })} more than your pay.</span>
        )}
      </div>
    </Disclosure>
  );
}
