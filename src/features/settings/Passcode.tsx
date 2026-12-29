import { useState, type FormEvent } from 'react';
import { Section } from '../../ui/components';
import { passcodeError, passcodeMatches, scramblePasscode } from '../../core/passcode';
import { forgetLock, isRemembered, rememberBrowser } from '../../state/lock';
import { useBudget } from '../../state/store';

/** Settings → Passcode: the lock screen on or off, a new passcode, and whether this browser asks for it. */
export function Passcode() {
  const { budget, update } = useBudget();
  const saved = budget.settings.passcode;
  const [changing, setChanging] = useState(false);
  // Changing or turning off the passcode asks for the current one first, so someone with your unlocked
  // phone (a remembered browser opens without it) can't quietly remove or replace the lock.
  const [verifyFor, setVerifyFor] = useState<null | 'change' | 'off'>(null);
  const [, redraw] = useState(0);
  const remembered = !!saved && isRemembered(saved);

  async function save(code: string, remember: boolean) {
    const next = await scramblePasscode(code);
    rememberBrowser(remember, next);
    update((b) => { b.settings.passcode = next; return b; });
    setChanging(false);
  }
  function turnOff() {
    forgetLock();
    update((b) => { delete b.settings.passcode; return b; });
  }

  return (
    <Section title="Passcode" summary={!saved ? 'Off' : remembered ? 'On · this browser is remembered' : 'On'}>
      {!saved || changing ? (
        <PasscodeForm changing={!!saved} onSave={(code, remember) => save(code, saved ? remembered : remember)}
          onCancel={saved ? () => setChanging(false) : undefined} />
      ) : verifyFor ? (
        <VerifyCurrent saved={saved} action={verifyFor === 'off' ? 'Turn off' : 'Continue'}
          note={verifyFor === 'off' ? 'Enter your passcode to turn it off. Every browser will then open without it.' : 'Enter your current passcode to change it.'}
          onOk={() => { const f = verifyFor; setVerifyFor(null); if (f === 'change') setChanging(true); else turnOff(); }}
          onCancel={() => setVerifyFor(null)} />
      ) : (
        <>
          <p className="small">This browser {remembered ? 'is remembered: it opens without asking.' : 'asks for it each time the app opens.'}</p>
          <div className="row gap-8 wrap">
            <button className="btn small" onClick={() => { rememberBrowser(!remembered, saved); redraw((n) => n + 1); }}>
              {remembered ? 'Forget this browser' : 'Remember this browser'}
            </button>
            <button className="btn small" onClick={() => setVerifyFor('change')}>Change passcode</button>
            <button className="btn small danger" onClick={() => setVerifyFor('off')}>Turn off</button>
          </div>
        </>
      )}
    </Section>
  );
}

/** Ask for the current passcode before a change that would weaken the lock (change it, or turn it off). */
function VerifyCurrent({ saved, action, note, onOk, onCancel }: {
  saved: string; action: string; note: string; onOk: () => void; onCancel: () => void;
}) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    try {
      if (await passcodeMatches(code, saved)) { onOk(); return; }
      setErr('That’s not the passcode.');
    } catch {
      setErr('This browser can’t check a passcode on this address.');
    }
    setCode(''); setChecking(false);
  }
  return (
    <form className="stack gap-12" onSubmit={submit}>
      <p className="small muted">{note}</p>
      <label className="field">Current passcode
        <input type="password" inputMode="numeric" autoComplete="current-password" autoFocus value={code}
          aria-invalid={err ? true : undefined} onChange={(e) => { setCode(e.target.value); setErr(''); }} />
        {err && <span className="error small" role="alert">{err}</span>}
      </label>
      <div className="row gap-8">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={!code || checking}>{checking ? 'Checking\u2026' : action}</button>
      </div>
    </form>
  );
}

function PasscodeForm({ changing, onSave, onCancel }: {
  changing: boolean; onSave: (code: string, remember: boolean) => Promise<void>; onCancel?: () => void;
}) {
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passcodeError(code) || (again !== code ? 'The two don’t match.' : '');
    if (problem) { setErr(problem); return; }
    setSaving(true);
    await onSave(code, remember);
  }
  const box = (value: string, set: (v: string) => void) => (
    <input type="password" inputMode="numeric" autoComplete="new-password" value={value} aria-invalid={err ? true : undefined}
      onChange={(e) => { set(e.target.value); setErr(''); }} />
  );

  return (
    <form className="stack gap-12" onSubmit={submit}>
      <p className="small muted">
        {changing ? 'Your other browsers will ask for the new one once.'
          : 'Asked for when the app opens, on all your devices.'}
        {' '}Don’t reuse a bank card PIN: a short one can be worked out from the scrambled copy saved with your budget.
      </p>
      <div className="form-grid">
        <label className="field">{changing ? 'New passcode' : 'Passcode'}{box(code, setCode)}</label>
        <label className="field">Type it again{box(again, setAgain)}</label>
      </div>
      {err && <p className="error small" role="alert">{err}</p>}
      {!changing && (
        <label className="check-row">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember this browser
        </label>
      )}
      <div className="row gap-8">
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        <button className="btn primary" disabled={saving}>{changing ? 'Save' : 'Turn on'}</button>
      </div>
    </form>
  );
}
