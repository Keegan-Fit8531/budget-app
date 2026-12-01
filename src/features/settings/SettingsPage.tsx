import { useEffect, useState } from 'react';
import { Icon } from '../../ui/Icon';
import { ColorPicker, Disclosure, PageHead, Section } from '../../ui/components';
import { DraftInput } from '../../ui/DraftInput';
import { fmtDay, monthName, ordinal, todayISO } from '../../core/dates';
import { clearPaydayMove, periodContaining, shiftPeriod } from '../../engine/periods';
import { cash, centsToInput, parseMoney } from '../../core/money';
import { nextColor } from '../../core/colors';
import { CostCategoriesEditor } from '../savings/CostCategories';
import { newId, useBudget } from '../../state/store';
import { ReaderCard } from '../../services/reader/ui/ReaderCard';
import { BankCard } from '../../services/bank/BankCard';
import { readTheme, saveTheme, type Theme } from '../../ui/theme';
import type { Budget, RuleBucket } from '../../core/types';
import { SyncCard } from '../../services/sync/SyncCard';
import { ExportMonth } from './ExportMonth';
import { SavedCopies } from './SavedCopies';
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
  const [payText, setPayText] = useState(centsToInput(s.expectedPay));
  // Follows the budget when it changes from elsewhere (a backup restored, a sync), or leaving the box would save the old pay back.
  useEffect(() => setPayText(centsToInput(s.expectedPay)), [s.expectedPay]);

  const p0 = periodContaining(todayISO(), s);
  const upcoming = [0, 1, 2, 3, 4, 5].map((n) => shiftPeriod(p0, n, s));

  // The payday day moves every pay, so it's only changed on purpose: what's typed is held here and
  // nothing changes until it's confirmed (a stray key press or scroll can't shift the budget).
  const [dayDraft, setDayDraft] = useState<string | null>(null);
  const dayText = dayDraft ?? String(s.paydayDay);
  const typedDay = /^\d{1,2}$/.test(dayText.trim()) ? Number(dayText.trim()) : NaN;
  const dayBad = dayDraft !== null && dayDraft.trim() !== '' && !(typedDay >= 1 && typedDay <= 31);
  const newDay = dayDraft !== null && !dayBad && typedDay !== s.paydayDay && !Number.isNaN(typedDay) ? typedDay : undefined;
  const withNewDay = newDay !== undefined ? periodContaining(todayISO(), { ...s, paydayDay: newDay }) : undefined;
  const dayMove = !withNewDay ? ''
    : withNewDay.start === todayISO() && p0.start !== withNewDay.start ? `Today becomes payday, and the next one is ${fmtDay(withNewDay.nextPayday)} (it's ${fmtDay(p0.nextPayday)} now).`
    : withNewDay.nextPayday === p0.nextPayday ? `Your next payday is still ${fmtDay(p0.nextPayday)}; later paydays move.`
    : `Your next payday moves from ${fmtDay(p0.nextPayday)} to ${fmtDay(withNewDay.nextPayday)}.`;
  const history = Object.entries(budget.payActuals).sort((a, b) => b[0].localeCompare(a[0]));
  const nets = history.map(([, n]) => n);
  const avgPay = nets.length ? Math.round(nets.reduce((x, y) => x + y, 0) / nets.length) : 0;
  const minPay = nets.length ? Math.min(...nets) : 0;
  const maxPay = nets.length ? Math.max(...nets) : 0;

  function setS<K extends keyof Budget['settings']>(k: K, v: Budget['settings'][K]) {
    update((b) => { b.settings[k] = v; return b; });
  }

  const costCount = (budget.costCategories ?? []).length;

  return (
    <>
      <PageHead title="Settings" />

      {/* Pay and the rule are what the budget runs on, so they're open. The rest opens when you need it. */}
      <section className="card stack gap-16">
        <h2 className="h2">Pay</h2>
        <div className="form-grid roomy">
          <label className="field">Payday (day of month)
            <input inputMode="numeric" value={dayText} aria-invalid={dayBad || undefined}
              onChange={(e) => setDayDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setDayDraft(null); }}
              onBlur={() => { if (newDay === undefined) setDayDraft(null); }} />
            {dayBad && <span className="error" role="alert">Enter a day of the month, from 1 to 31.</span>}
          </label>
          {newDay !== undefined && (
            <div className="tip stack gap-8 under" role="group" aria-label="Change payday">
              <span>
                <b>Change payday from the {ordinal(s.paydayDay)} to the {ordinal(newDay)}?</b>{' '}
                {dayMove} Every pay is then re-planned around the new dates, so costs dated near payday can land in a different pay.
              </span>
              <div className="row wrap gap-8">
                <button className="btn small primary" onClick={() => { setS('paydayDay', newDay); setDayDraft(null); }}>Change payday</button>
                <button className="btn small" onClick={() => setDayDraft(null)}>Keep the {ordinal(s.paydayDay)}</button>
              </div>
            </div>
          )}
          {/* Two short choices: a segmented control, as the rule and appearance below (dropdowns are for longer lists). */}
          <div className="field">If it falls on a Saturday
            <div className="seg fill" role="group" aria-label="If it falls on a Saturday">
              <button aria-pressed={s.saturday === 'friday'} onClick={() => setS('saturday', 'friday')}>Friday before</button>
              <button aria-pressed={s.saturday === 'monday'} onClick={() => setS('saturday', 'monday')}>Monday after</button>
            </div>
          </div>
          <div className="field">If it falls on a Sunday
            <div className="seg fill" role="group" aria-label="If it falls on a Sunday">
              <button aria-pressed={s.sunday === 'friday'} onClick={() => setS('sunday', 'friday')}>Friday before</button>
              <button aria-pressed={s.sunday === 'monday'} onClick={() => setS('sunday', 'monday')}>Monday after</button>
            </div>
          </div>
          <label className="field">Expected pay (NZD)
            <input inputMode="decimal" value={payText} onChange={(e) => setPayText(e.target.value)}
              onBlur={() => { const c = parseMoney(payText); if (c !== null && c > 0) { if (c !== s.expectedPay) setS('expectedPay', c); } else setPayText(centsToInput(s.expectedPay)); }} />
          </label>
          <label className="field">Pay lands in
            <select value={s.payAccountId} onChange={(e) => setS('payAccountId', e.target.value)}>
              {budget.accounts.filter((a) => a.kind === 'bank' && !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>
        <Disclosure title="Your next paydays" meta={`next ${fmtDay(upcoming[1]?.start ?? upcoming[0].start)}`}>
          <div className="conv">{upcoming.map((p) => <span key={p.start}>{fmtDay(p.start)} · {p.days} days</span>)}</div>
        </Disclosure>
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
        {history.length === 0 && <p className="small muted">Upload a payslip on the Planner to start your pay history.</p>}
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
                  onClick={() => update((b) => { delete b.payActuals[start]; if (b.payslips) delete b.payslips[start]; clearPaydayMove(b, start); return b; })}>
                  <Icon name="x" size={16} />
                </button>
              </div>
            );
          })}
        </div>
        {history.length > 1 && (
          <div className="between">
            <span className="small muted">Average {cash(avgPay)} · range {cash(minPay)} – {cash(maxPay)}</span>
            <button className="btn small" onClick={() => { setS('expectedPay', avgPay); setPayText(centsToInput(avgPay)); }}>Use average as expected pay</button>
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

      <ReaderCard />

      <BankCard />

      <ExportMonth />

      <SavedCopies />

      <YourData />
    </>
  );
}
