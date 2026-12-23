import { useEffect, useMemo, useState } from 'react';
import { MonthList, type ShownRow } from '../../shared/MonthList';
import { Section } from '../../ui/components';
import { useBudget } from '../../state/store';
import { COPIES_CHANGED, KEEP_DAYS, listCopies, readCopy, type CopyInfo } from '../../state/versions';
import { askConfirm } from '../../ui/confirm';
import { useKept } from '../../ui/kept';

/** Put back a saved copy of everything: one is kept each day, for 3 months (see versions.ts). */
export function SavedCopies() {
  const { restoreVersion } = useBudget();
  const [copies, setCopies] = useKept<CopyInfo[] | null>('copies', null); // kept, so the list is there when you come back
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Listed again whenever a copy is stored (Start over, a restore, a sync keeping a copy), not only on opening.
  useEffect(() => {
    const load = () => { void listCopies().then(setCopies); };
    load();
    window.addEventListener(COPIES_CHANGED, load);
    return () => window.removeEventListener(COPIES_CHANGED, load);
  }, []);
  const when = (at: string) => new Date(at).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  async function restore(c: CopyInfo) {
    if (!await askConfirm({ title: `Put back ${when(c.at)}?`, text: 'Everything goes back as it was then. What you have now is saved first, so you can switch back.', yes: 'Put back' })) return;
    const v = await readCopy(c.at);
    if (!v) { setMsg({ ok: false, text: 'That copy couldn’t be opened.' }); return; }
    restoreVersion(v);
    setMsg({ ok: true, text: `Put back as it was on ${when(c.at)}.` });
    setTimeout(() => { void listCopies().then(setCopies); }, 300);
  }
  const last = copies?.[0];
  const rows = useMemo(() => (copies ?? []).map((c): ShownRow => {
    const at = new Date(c.at), date = [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    return { id: c.at, date, amount: 0, name: c.summary, show: at.toLocaleString('en-NZ', { hour: 'numeric', minute: '2-digit' }), onClick: () => void restore(c) };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `restore` only uses what never changes
  }), [copies]);
  return (
    <Section title="Saved copies" summary={last ? `Last saved ${when(last.at)}` : copies ? 'None yet: one is saved each day you make a change' : ''}>
      <p className="small muted">A copy of everything is saved once a day, just before that day’s first change, and kept for {Math.round(KEEP_DAYS / 30)} months. If an upload or a change goes wrong, put one back: tap it below. What you have now is saved first, so you can switch back.</p>
      {copies && copies.length === 0 && <p className="small muted">No saved copies yet{typeof indexedDB === 'undefined' ? ': this browser can’t keep them' : ''}.</p>}
      {last && <button className="btn primary small" style={{ alignSelf: 'flex-start' }} onClick={() => void restore(last)}>Restore last saved</button>}
      <MonthList rows={rows} what="copies" />
      {msg && <p className={`small${msg.ok ? '' : ' error'}`} role="status">{msg.text}</p>}
    </Section>
  );
}
