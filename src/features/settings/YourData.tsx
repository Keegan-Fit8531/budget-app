import { useRef, useState } from 'react';
import { Section } from '../../ui/components';
import { todayISO } from '../../core/dates';
import { looksLikeBudget } from '../../core/valid';
import { UNREADABLE_PREFIX, useBudget } from '../../state/store';
import { askConfirm } from '../../ui/confirm';

/** Save text as a file. Not revoked straight away: Safari (iPhone) hasn't started the download yet, and it would fail. */
function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Budgets that couldn't all be read when they were opened, kept as they were saved (`state/store.tsx`). */
function unreadableKeys(): string[] {
  try { return Object.keys(localStorage).filter((k) => k.startsWith(UNREADABLE_PREFIX)).sort(); } catch { return []; }
}

/** Settings → Your data: download or restore a backup, get back what couldn't be read, or start over. */
export function YourData() {
  const { budget, replace, reset, sync } = useBudget();
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const unreadable = unreadableKeys();

  async function importData(file: File) {
    try {
      const data: unknown = JSON.parse(await file.text());
      if (!looksLikeBudget(data)) throw new Error('bad');
      replace(data);
      setMsg('Backup restored. What you had before is in Saved copies.');
    } catch {
      setMsg('That file isn’t a budget backup.');
    }
  }

  return (
    <Section title="Your data" summary="Download or restore a backup, or start over" forceOpen={unreadable.length > 0}>
      <p className="small muted">{sync.state === 'off' ? 'Right now your budget is saved in this browser only. Download a backup to move it to another device, or sync it above.' : 'Saved in this browser and synced to your private GitHub repo. A backup file is a copy you keep yourself.'}</p>
      <div className="row wrap gap-8">
        <button className="btn" onClick={() => download(JSON.stringify(budget, null, 2), `budget-backup-${todayISO()}.json`)}>Download backup</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>Restore backup</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importData(file);
          e.target.value = ''; // so choosing the same file again restores it again
        }} />
        <button className="btn danger" onClick={async () => { if (await askConfirm({ title: 'Start over with a blank budget?', text: `Your current budget is kept in Saved copies${sync.state === 'off' ? '' : ' and in the repo’s history, but the blank one syncs to every browser'}.`, yes: 'Start over', danger: true })) { reset(); setMsg('Started over with a blank budget. To undo it, use Saved copies → Restore last saved.'); } }}>
          Start over
        </button>
      </div>
      {unreadable.length > 0 && (
        <div className="row wrap gap-8">
          <span className="small grow">A budget that couldn’t all be read was kept as it was saved, so nothing set aside is lost.</span>
          <button className="btn small" onClick={() => download(localStorage.getItem(unreadable[unreadable.length - 1]) ?? '', `budget-as-saved-${todayISO()}.json`)}>Download it</button>
        </div>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </Section>
  );
}
