import { useState } from 'react';
import { Icon } from '../../ui/Icon';
import { PageHead, Section } from '../../ui/components';
import { ColorPicker } from '../../ui/ColorPicker';
import { askDelete } from '../../ui/confirm';
import { DraftInput } from '../../ui/DraftInput';
import { fmtDay, monthName, todayISO } from '../../core/dates';
import { removePay } from '../planner/logic/thisPay';
import { cash } from '../../core/money';
import { nextColor } from '../../core/colors';
import { CostCategoriesEditor } from '../savings/CostCategories';
import { newId, useBudget } from '../../state/store';
import { ReaderCard } from '../../services/reader/ui/ReaderCard';
import { BankCard } from '../../services/bank/BankCard';
import { readTheme, saveTheme, type Theme } from '../../ui/theme';
import type { Budget, RuleBucket } from '../../core/types';
import { SyncCard } from '../../services/sync/SyncCard';
import { WeddingCard } from '../../services/wedding/WeddingCard';
import { ExportMonth } from './ExportMonth';
import { PaySettings } from '../../shared/PaySettings';
import { SavedCopies } from './SavedCopies';
import { Passcode } from './Passcode';
import { YourData } from './YourData';

const RULES = [
  { name: '50/30/20', needs: 50, wants: 30, savings: 20 },
  { name: '60/20/20', needs: 60, wants: 20, savings: 20 },
  { name: '70/20/10', needs: 70, wants: 20, savings: 10 },
];

export function SettingsPage() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const { budget, update } = useBudget();
  const s = budget.settings;
  const history = Object.entries(budget.payActuals).sort((a, b) => b[0].localeCompare(a[0]));
  const nets = history.map(([, n]) => n);
  const avgPay = nets.length ? Math.round(nets.reduce((x, y) => x + y, 0) / nets.length) : 0;
  const minPay = nets.length ? Math.min(...nets) : 0;
  const maxPay = nets.length ? Math.max(...nets) : 0;

  function setS<K extends keyof Budget['settings']>(k: K, v: Budget['settings'][K]) {
    update((b) => { b.settings[k] = v; return b; });
  }

  /** Pay history's ✕. */
  async function forget(start: string) {
    const slip = budget.payslips?.[start];
    const changes = `${slip ? 'Its payslip goes too, and the' : 'The'} plan goes back to an estimate.${slip?.studentLoan ? ' The student loan stays as it is.' : ''}`;
    if (!await askDelete(`${monthName(start)} ${start.slice(0, 4)}’s pay`, changes)) return;
    update((b) => { removePay(b, start, todayISO()); return b; });
  }

  const costCount = (budget.costCategories ?? []).length;

  return (
    <>
      <PageHead title="Settings" />

      {/* Pay and the rule are what the budget runs on, so they're open. The rest opens when you need it.
          The Pay fields are shared with the Planner's Pay pop-up (shared/PaySettings.tsx). */}
      <section className="card stack gap-16">
        <h2 className="h2">Pay</h2>
        <PaySettings />
      </section>

      <section className="card stack gap-16">
        <h2 className="h2">Budgeting rule</h2>
        <div className="seg" role="group" aria-label="Rule" style={{ alignSelf: 'flex-start' }}>
          {RULES.map((r) => (
            <button key={r.name} aria-pressed={s.rule.name === r.name} onClick={() => setS('rule', r)}>{r.name}</button>
          ))}
          <button aria-pressed={!RULES.some((r) => r.name === s.rule.name)} onClick={() => setS('rule', { ...s.rule, name: 'Custom' })}>Custom</button>
        </div>
        <div className="form-grid tight">
          {(['needs', 'wants', 'savings'] as RuleBucket[]).map((k) => (
            <label key={k} className="field">{k === 'savings' ? 'Savings, debt %' : `${k[0].toUpperCase()}${k.slice(1)} %`}
              {/* Saved on leaving the box (each change re-balances), as a whole number from 0 to 100. */}
              <DraftInput type="number" min={0} max={100} value={String(s.rule[k])}
                check={(t) => (/^\d{1,3}$/.test(t.trim()) && Number(t) <= 100 ? '' : 'Enter a whole number from 0 to 100.')}
                onCommit={(v) => setS('rule', { ...s.rule, name: 'Custom', [k]: Math.min(100, Math.max(0, Math.round(Number(v)) || 0)) })} />
            </label>
          ))}
        </div>
        {s.rule.needs + s.rule.wants + s.rule.savings !== 100 && (
          <p className="small error" role="alert">These add up to {s.rule.needs + s.rule.wants + s.rule.savings}%: make them 100%, or Insights’ targets won’t add up to your pay.</p>
        )}
      </section>

      <section className="card stack gap-12">
        <h2 className="h2">Appearance</h2>
        <div className="seg" role="group" aria-label="Appearance" style={{ alignSelf: 'flex-start' }}>
          {(['auto', 'light', 'dark'] as const).map((t) => (
            <button key={t} aria-pressed={theme === t} onClick={() => { setTheme(t); saveTheme(t); }}>
              {t === 'auto' ? 'Match device' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
        <p className="small muted">Just for this device.</p>
      </section>

      <Section title="Pay history" summary={history.length ? `${history.length} pay${history.length === 1 ? '' : 's'} recorded · latest ${cash(history[0][1])}` : 'No pays recorded yet'}>
        {history.length === 0 && <p className="small muted">Upload a payslip (Add → Upload a document) to start your pay history.</p>}
        <div>
          {history.map(([start, net]) => {
            const slip = budget.payslips?.[start];
            return (
              <div key={start} className="list-row top">
                <span className="grow">
                  {monthName(start)} {start.slice(0, 4)}
                  <span className="small muted block">
                    {slip
                      ? `Paid ${fmtDay(slip.payDay)}` +
                        (slip.paye !== undefined ? ` · PAYE ${cash(slip.paye)}` : '') +
                        (slip.studentLoan !== undefined ? ` · student loan ${cash(slip.studentLoan)}` : '') +
                        (slip.kiwisaver !== undefined ? ` · KiwiSaver ${cash(slip.kiwisaver)}` : '') +
                        (slip.employerKiwisaver !== undefined ? ` + ${cash(slip.employerKiwisaver)} employer` : '')
                      : 'Typed in'}
                  </span>
                </span>
                <b className="num">{cash(net)}</b>
                <button className="icon-btn mini plain" aria-label={`Remove ${monthName(start)} pay`}
                  onClick={() => forget(start)}>
                  <Icon name="x" size={16} />
                </button>
              </div>
            );
          })}
        </div>
        {history.length > 1 && (
          <div className="between">
            <span className="small muted">Average {cash(avgPay)} · range {cash(minPay)} – {cash(maxPay)}</span>
            <button className="btn small" onClick={() => setS('expectedPay', avgPay)}>Use average as expected pay</button>
          </div>
        )}
      </Section>

      <Section title="Groups" summary={budget.groups.map((g) => g.name).join(', ')}>
        <div className="between">
          <p className="small muted grow">Groups drive the charts. Each one counts toward needs, wants or savings for the rule.</p>
          <button className="btn small" onClick={() => update((b) => { b.groups.push({ id: newId(), name: 'New group', color: nextColor(b.groups.map((x) => x.color)), bucket: 'wants' }); return b; })}>
            <Icon name="plus" size={16} /> Add group
          </button>
        </div>
        {budget.groups.map((g, i) => (
          <div key={g.id} className={`form-grid group-row${i ? ' rest' : ''}`}>
            <label className="field"><span>Name</span>
              <DraftInput value={g.name} aria-label={`Group name: ${g.name}`} onCommit={(v) => update((b) => { b.groups.find((x) => x.id === g.id)!.name = v.trim() || g.name; return b; })} />
            </label>
            <label className="field"><span>Counts as</span>
              <select value={g.bucket} aria-label={`${g.name} counts as`} onChange={(e) => update((b) => { b.groups.find((x) => x.id === g.id)!.bucket = e.target.value as RuleBucket; return b; })}>
                <option value="needs">Needs</option><option value="wants">Wants</option><option value="savings">Savings and debt</option>
              </select>
            </label>
            <ColorPicker value={g.color} onChange={(c) => update((b) => { b.groups.find((x) => x.id === g.id)!.color = c; return b; })} />
          </div>
        ))}
      </Section>

      <Section title="Savings cost categories" summary={costCount ? `${costCount} categor${costCount === 1 ? 'y' : 'ies'}` : 'For costs on savings goals'}>
        <CostCategoriesEditor />
      </Section>

      <SyncCard />

      <Passcode />

      <ReaderCard />

      <BankCard />

      <WeddingCard />

      <ExportMonth />

      <SavedCopies />

      <YourData />
    </>
  );
}
