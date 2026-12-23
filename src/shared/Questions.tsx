import { useEffect, useState } from 'react';
import { SYNCED } from '../services/bank/BankSync';
import { Icon } from '../ui/Icon';

// What Bill check (Accounts) and Plan check (Debts) share: a pop-up of questions about what the bank shows,
// which opens by itself for new ones, its button in the page's header, and the answers given, each with Undo.

const readSeen = (at: string): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(at) ?? '[]') as string[]); } catch { return new Set(); }
};
const writeSeen = (at: string, keys: Iterable<string>) => {
  try { localStorage.setItem(at, JSON.stringify([...keys].slice(-300))); } catch { /* private window: it just asks again */ }
};

/**
 * Whether the pop-up is open. It opens by itself after a bank sync (or on arrival) when a question hasn't been
 * shown on this device; `seenAt` is where the keys of those that have been are kept.
 */
export function useOpensForNew(seenAt: string, questions: { key: string }[]): { open: boolean; setOpen: (v: boolean) => void } {
  const [open, setOpen] = useState(false);
  const [synced, setSynced] = useState(0);
  useEffect(() => {
    const on = () => setSynced((n) => n + 1);
    window.addEventListener(SYNCED, on);
    return () => window.removeEventListener(SYNCED, on);
  }, []);
  const fresh = questions.filter((q) => !readSeen(seenAt).has(q.key)).map((q) => q.key).join();
  useEffect(() => { if (fresh) setOpen(true); }, [fresh, synced]);
  useEffect(() => {
    if (open) writeSeen(seenAt, new Set([...readSeen(seenAt), ...questions.map((q) => q.key)]));
  }, [seenAt, open, questions]);
  return { open, setOpen };
}

/** The header button: its name with how many are waiting (shown with none waiting too, while there are answers to undo). */
export function QuestionsButton({ name, icon, count, answers, onClick }: { name: string; icon: string; count: number; answers: number; onClick: () => void }) {
  if (!count && !answers) return null;
  return (
    <button className="btn" onClick={onClick} aria-label={count ? `${name}: ${count} to look at` : `${name}: your answers`}>
      <Icon name={icon} size={16} /> {name} {count > 0 && <span className="pill">{count}</span>}
    </button>
  );
}

/** "Your answers": each one, and Undo to be asked again. */
export function YourAnswers({ answers }: { answers: { key: string; title: string; undo: () => void }[] }) {
  if (!answers.length) return null;
  return (
    <section className="stack gap-8">
      <h3 className="h3">Your answers</h3>
      <div className="check-list">
        {answers.map((a) => (
          <div className="ask-row" key={a.key}>
            <span className="check-icon"><Icon name="check" size={16} /></span>
            <div className="row gap-6 min0" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="small min0">{a.title}</span>
              <button className="btn small ghost" onClick={a.undo}>Undo</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
