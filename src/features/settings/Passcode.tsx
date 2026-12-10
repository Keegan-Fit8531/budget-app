import { useState, type FormEvent } from 'react';
import { Section } from '../../ui/components';
import { askConfirm } from '../../ui/confirm';
import { passcodeError, scramblePasscode } from '../../core/passcode';
import { forgetLock, isRemembered, rememberBrowser } from '../../state/lock';
import { useBudget } from '../../state/store';

/** Settings → Passcode: the lock screen on or off, a new passcode, and whether this browser asks for it. */
export function Passcode() {
  const { budget, update } = useBudget();
  const saved = budget.settings.passcode;
  const [changing, setChanging] = useState(false);
  const [, redraw] = useState(0);
  const remembered = !!saved && isRemembered(saved);

  async function save(code: string, remember: boolean) {
    const next = await scramblePasscode(code);
    rememberBrowser(remember, next);
    update((b) => { b.settings.passcode = next; return b; });
    setChanging(false);
  }
  async function turnOff() {
    if (!await askConfirm({ title: 'Turn the passcode off?', text: 'Every browser will open without it.', yes: 'Turn off', danger: true })) return;
    forgetLock();
    update((b) => { delete b.settings.passcode; return b; });
  }

  return (
    <Section title="Passcode" summary={!saved ? 'Off' : remembered ? 'On · this browser is remembered' : 'On'}>
      {!saved || changing ? (
        <PasscodeForm changing={!!saved} onSave={(code, remember) => save(code, saved ? remembered : remember)}
          onCancel={saved ? () => setChanging(false) : undefined} />
      ) : (
        <>
          <p className="small">This browser {remembered ? 'is remembered: it opens without asking.' : 'asks for it each time the app opens.'}</p>
          <div className="row gap-8 wrap">
            <button className="btn small" onClick={() => { rememberBrowser(!remembered, saved); redraw((n) => n + 1); }}>
              {remembered ? 'Forget this browser' : 'Remember this browser'}
            </button>
            <button className="btn small" onClick={() => setChanging(true)}>Change passcode</button>
            <button className="btn small danger" onClick={turnOff}>Turn off</button>
          </div>
        </>
      )}
    </Section>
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
          <input type="checkbox" className="check" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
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
