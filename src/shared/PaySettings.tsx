import { useEffect, useState } from 'react';
import { Disclosure } from '../ui/components';
import { fmtDay, ordinal, todayISO } from '../core/dates';
import { periodContaining, shiftPeriod } from '../engine/periods';
import { centsToInput, parseMoney } from '../core/money';
import { useBudget } from '../state/store';
import type { Budget } from '../core/types';

/**
 * The pay settings: payday's day (changed only once confirmed), what happens when it falls on a weekend,
 * the expected pay and the account it lands in, and the next paydays. On Settings, and in the Planner's Pay pop-up.
 */
export function PaySettings() {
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
  function setS<K extends keyof Budget['settings']>(k: K, v: Budget['settings'][K]) {
    update((b) => { b.settings[k] = v; return b; });
  }

  return (
    <>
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
    </>
  );
}
