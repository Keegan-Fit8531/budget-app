import { useState, type FormEvent, type ReactNode } from 'react';
import { LogoMark } from '../ui/LogoMark';
import { passcodeMatches } from '../core/passcode';
import { useLock } from '../state/lock';
import { useBudget } from '../state/store';

/**
 * The app (`children`), or the lock screen while this browser needs the passcode (`state/lock.ts`). Wraps the
 * app in `main.tsx`, so a change to the budget doesn't draw the whole app again from here.
 */
export function PasscodeGate({ children }: { children: ReactNode }) {
  const { budget } = useBudget();
  const saved = budget.settings.passcode;
  const lock = useLock(saved);
  return lock.locked && saved ? <LockScreen saved={saved} onOpen={lock.open} /> : <>{children}</>;
}

/** Only the passcode form: nothing of the budget is drawn until it's right. */
function LockScreen({ saved, onOpen }: { saved: string; onOpen: (remember: boolean) => void }) {
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    try {
      if (await passcodeMatches(code, saved)) { onOpen(remember); return; }
      setErr('That’s not the passcode.');
    } catch {
      // Checking needs a secure page (https, or localhost on a computer): a phone on a computer's Wi-Fi address isn't one.
      setErr('This browser can’t check a passcode on this address.');
    }
    setCode('');
    setChecking(false);
  }

  return (
    <main className="lock-screen">
      <form className="card stack gap-16" onSubmit={submit}>
        <div className="row gap-12"><LogoMark size={36} /><span className="h2">Paydays</span></div>
        <label className="field">Passcode
          <input type="password" inputMode="numeric" autoComplete="current-password" autoFocus value={code}
            aria-invalid={err ? true : undefined} aria-describedby={err ? 'lock-error' : undefined}
            onChange={(e) => { setCode(e.target.value); setErr(''); }} />
          {err && <span id="lock-error" className="error small" role="alert">{err}</span>}
        </label>
        <label className="check-row">
          <input type="checkbox" className="check" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember this browser
        </label>
        <button className="btn primary" disabled={!code || checking}>{checking ? 'Checking…' : 'Unlock'}</button>
        <p className="small muted">Forgot it? On a browser you’ve remembered, change it in Settings → Passcode.</p>
      </form>
    </main>
  );
}
