import { useEffect, useMemo, useState } from 'react';
import { fmtShort, todayISO } from '../../core/dates';
import { cash } from '../../core/money';
import { SYNCED } from '../../services/bank/BankCard';
import { useBudget } from '../../state/store';
import { Icon } from '../../ui/Icon';
import { Modal, ModalFoot } from '../../ui/components';
import { GEM_PLAN_MONTHS } from './logic/gem/gem';
import { answerPlan, planAnswers, planQuestions, undoPlanAnswer, type PlanQuestion } from './logic/gem/planCheck';

// Plan check: the Debts page's pop-up for big card purchases the bank can't say the plan of (a special
// deal, or an older 6-month plan). Opens by itself when a sync turns up one you haven't been shown, like
// Bill check on Accounts.

const SEEN_KEY = 'paydays.plancheck.seen';
const readSeen = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]); } catch { return new Set(); }
};
const writeSeen = (keys: Iterable<string>) => {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...keys].slice(-300))); } catch { /* private window: it just asks again */ }
};

/** The questions now, and whether the pop-up is open. Opens by itself after a sync (or on arrival) when there's a new one. */
export function usePlanCheck(): { questions: PlanQuestion[]; open: boolean; setOpen: (v: boolean) => void } {
  const { budget } = useBudget();
  const questions = useMemo(() => planQuestions(budget, todayISO()), [budget]);
  const [open, setOpen] = useState(false);
  const [synced, setSynced] = useState(0);
  useEffect(() => {
    const on = () => setSynced((n) => n + 1);
    window.addEventListener(SYNCED, on);
    return () => window.removeEventListener(SYNCED, on);
  }, []);
  const fresh = questions.filter((q) => !readSeen().has(q.key)).map((q) => q.key).join();
  useEffect(() => { if (fresh) setOpen(true); }, [fresh, synced]);
  useEffect(() => { if (open) writeSeen(new Set([...readSeen(), ...questions.map((q) => q.key)])); }, [open, questions]);
  return { questions, open, setOpen };
}

/** The header button: "Plan check" with how many are waiting (shown with none waiting too, while there are answers to undo). */
export function PlanCheckButton({ count, onClick }: { count: number; onClick: () => void }) {
  const { budget } = useBudget();
  if (!count && !planAnswers(budget).length) return null;
  return (
    <button className="btn" onClick={onClick} aria-label={count ? `Plan check: ${count} to look at` : 'Plan check: your answers'}>
      <Icon name="card" size={16} /> Plan check {count > 0 && <span className="pill">{count}</span>}
    </button>
  );
}

export function PlanCheckModal({ questions, onClose }: { questions: PlanQuestion[]; onClose: () => void }) {
  const { budget, update } = useBudget();
  const today = todayISO();
  // What's left on it is worked out from the card's balance, not asked: shown under Your answers.
  const answer = (q: PlanQuestion, months: number) => update((b) => { answerPlan(b, q, months, today); return b; });
  const answers = useMemo(() => planAnswers(budget), [budget]);
  return (
    <Modal title="Plan check" sub="Big purchases not on a 6-month plan: pick each one’s plan. What’s left is worked out from your balance." onClose={onClose}>
      {(close) => (
        <div className="stack gap-16">
          {!questions.length && !answers.length && (
            <div className="tip small"><Icon name="check" /><span>All sorted: every big purchase has its plan.</span></div>
          )}
          {questions.length > 0 && (
            <div className="check-list">
              {questions.map((q) => (
                <div className="ask-row" key={`${q.debtId}-${q.key}`}>
                  <span className="check-icon"><Icon name="card" size={16} /></span>
                  <div className="stack gap-6 min0">
                    <b>{q.name} · {cash(q.amount)}</b>
                    <span className="small muted">{q.debtName} · {fmtShort(q.date)} {q.date.slice(0, 4)}{q.pending ? ' · pending' : ''}</span>
                    {/* One dropdown, not a button per length: the list stays short enough to see Later. */}
                    <select aria-label={`Plan for ${q.name}`} value="" style={{ maxWidth: 220 }} onChange={(e) => { if (e.target.value) answer(q, Number(e.target.value)); }}>
                      <option value="">Choose its plan…</option>
                      {GEM_PLAN_MONTHS.map((m) => <option key={m} value={m}>{m} months</option>)}
                      <option value="0">No plan</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
          {answers.length > 0 && (
            <section className="stack gap-8">
              <h3 className="h3">Your answers</h3>
              <div className="check-list">
                {answers.map((a) => (
                  <div className="ask-row" key={`${a.debtId}-${a.key}`}>
                    <span className="check-icon"><Icon name="check" size={16} /></span>
                    <div className="row gap-6 min0" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="small min0">{a.title}</span>
                      <button className="btn small ghost" onClick={() => update((b) => { undoPlanAnswer(b, a.debtId, a.key, today); return b; })}>Undo</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          <ModalFoot>
            <button className="btn" onClick={close}>{questions.length ? 'Later' : 'Close'}</button>
          </ModalFoot>
        </div>
      )}
    </Modal>
  );
}
