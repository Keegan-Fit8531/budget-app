import { useState } from 'react';
import { backfill, said, saidStopped } from './BankSync';
import { addGoalFor, applyBank, BANK_URL, bankMessage, fetchBank, readBankConfig, sinceFor, stoppedBanks, suggestLink, writeBankConfig, type BankData } from './bank';
import { cash } from '../../core/money';
import { csvTargets } from '../reader/check/transactions';
import { newId, updateAndGet, useBudget } from '../../state/store';
import { Section } from '../../ui/components';

const NEW_GOAL = 'saving:new';

/** Settings → Bank connection: the passphrase for your Akahu server function, and what each bank account fills. */
export function BankCard() {
  const { budget, update } = useBudget();
  const [conf, setConf] = useState(readBankConfig);
  const [key, setKey] = useState('');
  const [data, setData] = useState<BankData | null>(null);
  const [links, setLinks] = useState<Record<string, string>>(budget.bankLinks ?? {});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const targets = csvTargets(budget);
  const goals = budget.savings ?? [];

  async function load(c = conf) {
    if (!c) return;
    setBusy(true); setMsg(null);
    try {
      const d = await fetchBank(c, sinceFor(c), undefined, true);
      writeBankConfig({ ...c, lastRefresh: new Date().toISOString() });
      setData(d);
      setLinks((cur) => Object.fromEntries(d.accounts.map((a) => [a.id, cur[a.id] ?? budget.bankLinks?.[a.id] ?? (suggestLink(budget, a, d.accounts) || '')])));
      setMsg({ ok: true, text: `${saidStopped(stoppedBanks(budget, d.accounts))}Connected: ${d.accounts.length} account${d.accounts.length === 1 ? '' : 's'}. Check where each one goes, then Save and sync.` });
    } catch (e) { setMsg({ ok: false, text: bankMessage(e) }); } finally { setBusy(false); }
  }

  async function save() {
    if (!data || !conf) return;
    const result = await updateAndGet(update, (b) => {
      const chosen = { ...links };
      // A new savings goal for an account (KiwiSaver), made once and then linked to it.
      for (const a of data.accounts) if (chosen[a.id] === NEW_GOAL) chosen[a.id] = addGoalFor(b, a, newId(), newId());
      b.bankLinks = { ...(b.bankLinks ?? {}), ...chosen };
      return applyBank(b, data, chosen);
    });
    const next = { ...(readBankConfig() ?? conf), lastSync: new Date().toISOString() };
    writeBankConfig(next); setConf(next);
    setMsg({ ok: true, text: said(result) });
    // A newly linked card or account: its older history too (the sync above only went back a week).
    const fresh = Object.entries(links).some(([id, l]) => l.includes(':') && budget.bankLinks?.[id] !== l);
    if (fresh) void backfill(update, conf);
    setData(null);
  }

  return (
    <Section title="Bank connection" summary={conf ? `Akahu${conf.lastSync ? `: last synced ${new Date(conf.lastSync).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ': not synced yet'}` : 'Off: upload statements instead'}>
      <p className="small muted">Your bank’s transactions and balances, read through Akahu (read-only: it can’t move money). Your Akahu tokens are kept in your own Supabase function, not here; this browser only keeps the passphrase. It updates by itself every hour while the app is open, and asks your bank for the latest each time.</p>
      {!conf ? (
        <div className="row wrap gap-8">
          <input type="password" className="grow" value={key} placeholder="PAYDAYS_KEY passphrase" aria-label="Passphrase" autoComplete="off" onChange={(e) => setKey(e.target.value)} />
          <button className="btn primary" disabled={key.trim().length < 12 || busy} onClick={() => { const c = { url: BANK_URL, key: key.trim() }; writeBankConfig(c); setConf(c); setKey(''); void load(c); }}>Connect</button>
        </div>
      ) : (
        <>
        <label className="check-row small">
          <input type="checkbox" checked={budget.bankAuto !== false} onChange={(e) => update((b) => { b.bankAuto = e.target.checked ? undefined : false; return b; })} />
          <span><b>Update automatically from the bank</b><span className="xs muted block">{budget.bankAuto !== false
            ? 'Linked accounts’ transactions and balances update by themselves. Turn off to go back to entering balances and uploading statements yourself.'
            : 'Manual mode: nothing updates by itself and balances are left to you. Sync now still adds transactions.'}</span></span>
        </label>
        <div className="row wrap gap-8">
          <button className="btn primary" disabled={busy} onClick={() => void load()}>{busy ? 'Checking…' : 'Sync now'}</button>
          <button className="btn" onClick={() => { writeBankConfig(null); setConf(null); setData(null); setMsg({ ok: true, text: 'Disconnected on this device. To stop all access, delete the personal app in Akahu.' }); }}>Disconnect</button>
        </div>
        </>
      )}
      {data && (
        <div className="stack gap-8">
          {data.accounts.map((a) => (
            <label key={a.id} className="field">{a.name}{a.institution ? ` (${a.institution}${a.number ? ` ${a.number}` : ''})` : ''}{a.balance !== null && !a.transactions ? `: ${cash(Math.round(a.balance * 100), { whole: true })}` : ''}
              <select value={links[a.id] ?? ''} onChange={(e) => setLinks({ ...links, [a.id]: e.target.value })}>
                <option value="">Choose…</option>
                {a.transactions && targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                {goals.length > 0 && <optgroup label="Savings goal (its balance follows this account)">{goals.map((g) => <option key={g.id} value={`saving:${g.id}`}>{g.name}</option>)}</optgroup>}
                <option value={NEW_GOAL}>+ New savings goal (e.g. KiwiSaver)</option>
                <option value="ignore">Don’t use this one</option>
              </select>
              {!a.transactions && <span className="xs muted">Only its balance comes through (an investment or KiwiSaver): link it to a savings goal to keep the goal’s balance up to date.</span>}
            </label>
          ))}
          <div className="row end"><button className="btn primary" disabled={data.accounts.some((a) => !links[a.id])} onClick={() => void save()}>Save and sync</button></div>
        </div>
      )}
      {msg && <p className={`small${msg.ok ? '' : ' error'}`} role="status">{msg.text}</p>}
    </Section>
  );
}
