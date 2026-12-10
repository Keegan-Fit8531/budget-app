import { useEffect, useRef, useState } from 'react';
import { Section } from '../../ui/components';
import { askConfirm } from '../../ui/confirm';
import { useBudget } from '../../state/store';
import { clearWeddingLink, plannerHost, readWeddingCode, readWeddingConfig, WEDDING_LINK, weddingLink, writeWeddingConfig, type WeddingCode, type WeddingConfig } from './weddingConfig';
import { guessWeddingGoal, weddingGoals } from './weddingCosts';
import { syncWeddingNow, useWeddingStatus, type WeddingStatus } from './weddingStatus';

const when = (iso: string) => new Date(iso).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function pillText(s: WeddingStatus, c: WeddingConfig): string {
  if (s.state === 'syncing') return 'Syncing…';
  if (s.state === 'synced') return `Synced ${new Date(s.at).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })}`;
  if (s.state === 'error') return 'Not synced';
  if (s.state === 'waiting') return 'Waiting';
  return c.lastSync ? `Synced ${when(c.lastSync)}` : 'Not synced yet';
}

/** Settings → Wedding planner: keep a savings goal's costs the same as the wedding planner's budget. */
export function WeddingCard() {
  const { budget } = useBudget();
  const status = useWeddingStatus();
  const [conf, setConf] = useState(readWeddingConfig);
  // A link the app was opened from, or a code pasted here: shown to check before connecting.
  const [offer, setOffer] = useState<WeddingCode | null>(weddingLink);
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const goals = weddingGoals(budget);
  const [goalId, setGoalId] = useState(() => conf?.goalId ?? guessWeddingGoal(budget) ?? '');
  const goal = conf?.goalId ? goals.find((g) => g.id === conf.goalId) : undefined;
  const top = useRef<HTMLSpanElement>(null);
  // Stays open once you've connected here, to see it sync.
  const [stayOpen, setStayOpen] = useState(false);
  // Opened from the planner's link: show it, and bring this card into view.
  useEffect(() => {
    const show = () => { setOffer(weddingLink()); setTimeout(() => top.current?.scrollIntoView({ block: 'center' }), 50); };
    if (weddingLink()) show();
    window.addEventListener(WEDDING_LINK, show);
    return () => window.removeEventListener(WEDDING_LINK, show);
  }, []);

  function save(next: WeddingConfig | null) {
    writeWeddingConfig(next, true);
    setConf(next);
    if (next) syncWeddingNow();
  }
  function connect() {
    if (!offer?.ok || !goalId) return;
    // The same planner keeps the changes already made from it, to report back.
    save({ ...offer.config, goalId, acks: conf?.url === offer.config.url ? conf.acks : undefined });
    setOffer(null); clearWeddingLink(); setNote(''); setStayOpen(true);
  }
  function read() {
    const r = readWeddingCode(code);
    setOffer(r);
    if (r.ok) setCode('');
  }
  async function changeGoal(id: string) {
    const g = goals.find((x) => x.id === id);
    if (!conf || !g) return;
    if (goal && !await askConfirm({ title: `Sync ${g.name} instead?`, text: 'The planner’s budget becomes its costs.', yes: 'Sync it' })) return;
    save({ ...conf, goalId: id, lastSent: undefined });
  }

  const paste = (label: string) => (
    <>
      <label className="field">{label}
        <input value={code} onChange={(e) => { setCode(e.target.value); setOffer(null); }} placeholder="Paste it here" autoComplete="off" />
      </label>
      {offer && !offer.ok && <p className="small error" role="alert">{offer.reason}</p>}
      <div className="row"><button className="btn primary" disabled={!code.trim()} onClick={read}>Continue</button></div>
    </>
  );

  const asking = offer?.ok ? (
    <>
      <span ref={top} />
      <p className="small">Connect to the wedding planner at <b>{plannerHost(offer.config)}</b>? It sees the goal’s costs, who paid them and what’s saved, and can add, change and remove its costs. Nothing else in your budget goes to it.</p>
      {goals.length ? (
        <label className="field">Savings goal for the wedding
          <select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
            {!goalId && <option value="">Choose…</option>}
            {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <span className="xs muted">The planner’s budget becomes this goal’s costs, and costs added in the planner are added to it.</span>
        </label>
      ) : <p className="small error">No savings goals here. Add one for the wedding first (Savings, then Add), or if your budget is in another browser or the app on your home screen, paste the planner’s code in Settings there.</p>}
      <div className="row wrap gap-8">
        <button className="btn" onClick={() => { setOffer(null); clearWeddingLink(); }}>Cancel</button>
        <button className="btn primary" disabled={!goalId} onClick={connect}>Connect</button>
      </div>
    </>
  ) : null;

  return (
    <Section title="Wedding planner" forceOpen={stayOpen || !!offer || status.state === 'error' || (!!conf && !goal)}
      summary={!conf ? 'Off' : goal ? `Syncing ${goal.name}` : 'Choose the goal'}
      action={conf ? <span className={`pill ${status.state === 'error' ? 'bad' : 'good'}`} role="status">{pillText(status, conf)}</span> : undefined}>
      {asking ?? (!conf ? (
        <>
          <p className="small muted">Keeps a savings goal’s costs the same as your wedding planner’s budget: what each costs, what’s paid and what’s saved. The planner gives you a link (Budget, then Connect Paydays): open it here, or paste it below.</p>
          {paste('Link or code from the planner')}
        </>
      ) : (
        <>
          <p className="small muted">Changes made in the planner ({plannerHost(conf)}) come in when this app opens. Changes made here go there a moment later. The planner’s key is kept in this browser only.</p>
          {status.state === 'error' && <p className="small error" role="alert">{status.message}</p>}
          {status.state === 'waiting' && <p className="small">Changes from the planner come in once your budget syncs again (Sync across browsers).</p>}
          {status.state === 'synced' && status.waiting > 0 && <p className="small">{plural(status.waiting, 'change')} in the planner still to come.</p>}
          {status.state === 'synced' && status.problems.length > 0 && (
            <ul className="small stack gap-4" style={{ margin: 0, paddingLeft: 18 }}>{status.problems.map((p) => <li key={p}>{p} Fix it in the planner.</li>)}</ul>
          )}
          <label className="field">Savings goal for the wedding
            <select value={conf.goalId && goal ? conf.goalId : ''} onChange={(e) => void changeGoal(e.target.value)}>
              {!goal && <option value="">Choose…</option>}
              {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <div className="row wrap gap-8">
            <button className="btn primary" onClick={syncWeddingNow} disabled={!goal || status.state === 'syncing'}>Sync now</button>
            <button className="btn" onClick={() => { save(null); setNote('Disconnected on this device. The planner keeps its budget as it is.'); }}>Disconnect</button>
          </div>
          {status.state === 'error' && paste('Made a new link in the planner? Paste it here')}
        </>
      ))}
      {note && <p className="small" role="status">{note}</p>}
    </Section>
  );
}
