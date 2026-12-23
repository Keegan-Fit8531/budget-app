import { useState } from 'react';
import { convert } from '../engine/frequency';
import { envelopeBudget, setAsidePerPay, spanWord } from '../engine/setAside';
import { addDays, dateError, fmtShort, todayISO, weekday, WEEKDAY_NAMES } from '../core/dates';
import { goneThisPay } from '../engine/occurrences';
import { amountError, cash, centsToInput, parseMoney } from '../core/money';
import { newId, useBudget } from '../state/store';
import type { Cents, DateRange, EnvelopeSpan, Frequency, Item } from '../core/types';
import { Modal, ModalFoot } from '../ui/components';
import { useChanged } from '../ui/unsaved';
import { askConfirm } from '../ui/confirm';
import { accountChoices } from './accountChoices';
import { BreaksField, withDraft } from './BreaksField';
import { PaidBackField, fromDrafts, toDrafts } from './PaidBackField';

const FREQS: { v: Frequency; label: string }[] = [
  { v: 'once', label: 'One-off' },
  { v: 'weekly', label: 'Weekly' },
  { v: 'fortnightly', label: 'Fortnightly' },
  { v: 'monthly', label: 'Monthly' },
  { v: 'yearly', label: 'Yearly' },
];

const SPANS: { v: EnvelopeSpan; label: string }[] = [
  { v: 'week', label: 'Week' },
  { v: 'fortnight', label: 'Fortnight' },
  { v: 'month', label: 'Pay (monthly)' },
];

/**
 * `checkDate`: opened from the bill check's "hasn't come out", so the date warning shows before it's changed.
 * `shared`: from its "Yes, it's shared": the whole bill as the amount, and who pays back open with a line for each other
 * part at the old amount (your share was the plan), to name.
 */
export function ItemModal({ item, accountId, checkDate, shared, onClose }: {
  item?: Item; accountId?: string; checkDate?: boolean; shared?: { amount: Cents; times: number }; onClose: () => void;
}) {
  const { budget, update } = useBudget();
  const accounts = accountChoices(budget, item?.accountId, (a) => a.kind === 'bank');
  const [name, setName] = useState(item?.name ?? '');
  const [amount, setAmount] = useState(item ? centsToInput(shared?.amount ?? item.amount) : '');
  // A new cost starts as Monthly: most bills are, and one saved as One-off by mistake counts in one pay only.
  const [freq, setFreq] = useState<Frequency>(item?.frequency ?? 'monthly');
  const [start, setStart] = useState(item?.start ?? todayISO());
  const [end, setEnd] = useState(item?.end ?? '');
  const [acc, setAcc] = useState(item?.accountId ?? accountId ?? budget.settings.payAccountId);
  const [note, setNote] = useState(item?.note ?? '');
  const [inWeeks, setInWeeks] = useState(item?.showInWeeks ?? false);
  const [skip, setSkip] = useState(String(item?.skipIfWithin ?? 0));
  const [aside, setAside] = useState(item?.setAside ?? false);
  const [envelope, setEnvelope] = useState(item?.envelope !== undefined);
  // Until a timeframe is picked, it follows how often (weekly → a week's envelope).
  const [spanPick, setSpanPick] = useState<EnvelopeSpan | null>(item?.envelope ?? null);
  const [maxSaved, setMaxSaved] = useState(item?.maxSaved ? centsToInput(item.maxSaved) : '');
  const [under, setUnder] = useState(item?.envelopeUnder ? centsToInput(item.envelopeUnder) : '');
  const [breaks, setBreaks] = useState<DateRange[]>(item?.breaks ?? []);
  const [breakDraft, setBreakDraft] = useState<DateRange>({ from: '', to: '' });
  const [backs, setBacks] = useState(() => (shared && item && !item.paidBack?.length
    ? Array.from({ length: shared.times - 1 }, () => ({ who: '', amount: centsToInput(item.amount) }))
    : toDrafts(item?.paidBack)));
  const [err, setErr] = useState('');
  // Anything changed: closing it by mistake (Back, Escape, a tap outside) asks first.
  const dirty = useChanged({ name, amount, freq, start, end, acc, note, inWeeks, skip, aside, envelope, spanPick, maxSaved, under, breaks, breakDraft, backs });

  const cents = parseMoney(amount);
  // Money put aside each pay (a WOF, tyres): only for something that repeats.
  const keep = aside && !envelope && freq !== 'once';
  const envOn = envelope && freq !== 'once';
  const weekly = freq === 'weekly' && !keep && !envOn;
  const span: EnvelopeSpan = spanPick ?? (freq === 'weekly' ? 'week' : freq === 'fortnightly' ? 'fortnight' : 'month');
  // A new first date that puts a payment earlier in this pay (20 Dec with last year's year): the bank won't
  // show it, so the bill check would ask if it's been paid. Say so, and offer its next date instead.
  const early = freq !== 'once' && !keep && !envOn && !dateError(start) && (checkDate || start !== item?.start)
    ? goneThisPay({ frequency: freq, start, end: end || undefined, breaks }, todayISO(), budget.settings) : undefined;
  const withYear = (d: string) => `${fmtShort(d)} ${d.slice(0, 4)}`;

  function save() {
    if (!name.trim()) return setErr('Enter a name.');
    if (cents === null || cents <= 0) return setErr(amountError(cents));
    const badDate = dateError(start) || (freq === 'once' ? '' : dateError(end, true));
    if (badDate) return setErr(badDate);
    if (end && end < start) return setErr('The end date is before the start date.');
    let cap: number | undefined;
    if (keep && maxSaved.trim() !== '') {
      const parsed = parseMoney(maxSaved);
      if (parsed === null || parsed <= 0) return setErr('Max saved should be an amount above $0, or left blank.');
      cap = parsed;
    }
    let limit: number | undefined;
    if (envOn && under.trim() !== '') {
      const parsed = parseMoney(under);
      if (parsed === null || parsed <= 0) return setErr('"Only purchases under" should be an amount above $0, or left blank.');
      limit = parsed;
    }
    // Breaks (school holidays) only for an ordinary cost that repeats: money put aside isn't paid on dates.
    const offs = freq !== 'once' && !keep && !envOn ? withDraft(breaks, breakDraft) : [];
    if (typeof offs === 'string') return setErr(offs);
    // Others' part of a shared bill: ordinary costs that repeat, like breaks.
    const paidBack = freq !== 'once' && !keep && !envOn ? fromDrafts(backs, cents) : [];
    if (typeof paidBack === 'string') return setErr(paidBack);
    const next: Item = {
      ...item, // keep anything this form doesn't edit
      id: item?.id ?? newId(), name: name.trim(), amount: cents, frequency: freq, start,
      end: freq !== 'once' && end ? end : undefined, accountId: acc, note: note.trim() || undefined,
      showInWeeks: weekly ? inWeeks : undefined,
      skipIfWithin: weekly && Number(skip) > 0 ? Number(skip) : undefined,
      setAside: keep || undefined,
      envelope: envOn ? span : undefined,
      ...(cap ? { maxSaved: cap } : {}),
      ...(limit ? { envelopeUnder: limit } : {}),
      ...(offs.length ? { breaks: offs } : {}),
      ...(paidBack.length ? { paidBack } : {}),
    };
    if (!offs.length) delete next.breaks;
    if (!paidBack.length) delete next.paidBack;
    if (!cap) delete next.maxSaved;
    if (!limit) delete next.envelopeUnder;
    if (!keep) delete next.setAside;
    if (!envOn) delete next.envelope;
    update((b) => {
      const i = b.items.findIndex((x) => x.id === next.id);
      if (i >= 0) b.items[i] = next; else b.items.push(next);
      return b;
    });
    onClose();
  }

  async function remove() {
    if (!item) return;
    // Asked first, like removing a debt or goal: a tap on Delete beside Save can't lose a cost.
    if (!await askConfirm({ title: `Delete ${item.name}?`, text: 'It stops being planned from now on. To get it back, add it again or use Settings → Saved copies.', yes: 'Delete', danger: true })) return;
    update((b) => ({ ...b, items: b.items.filter((x) => x.id !== item.id) }));
    onClose();
  }

  return (
    <Modal title={item ? 'Edit cost' : 'Add a cost'} onClose={onClose} dirty={dirty}>
      <label className="field">Name
        <input autoFocus={!item} value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} placeholder="Netflix" />
      </label>

      <div className="form-grid">
        <label className="field">Amount (NZD)
          <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setErr(''); }} placeholder="18.00" />
        </label>
        <label className="field">How often
          <select value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>
            {FREQS.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
          </select>
        </label>
      </div>

      {cents !== null && cents > 0 && freq !== 'once' && (
        <div className="conv" aria-label="Same cost in other frequencies">
          <span>{cash(convert(cents, freq, 'week'))} / week</span>
          <span>{cash(convert(cents, freq, 'fortnight'))} / fortnight</span>
          <span>{cash(convert(cents, freq, 'month'))} / month avg</span>
          <span>{cash(convert(cents, freq, 'year'))} / year</span>
        </div>
      )}

      {freq !== 'once' && (
        <label className="check-row" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={aside} disabled={envelope} onChange={(e) => { setAside(e.target.checked); if (e.target.checked) setEnvelope(false); }} style={{ width: 20, height: 20, flex: 'none', marginTop: 2, accentColor: 'var(--brand)' }} />
          <span>
            Put aside, don't pay out
            <span className="small muted block">
              {keep && cents !== null && cents > 0
                ? <>Each payday puts <b>{cash(setAsidePerPay({ amount: cents, frequency: freq }))}</b> aside in the account. It stays there until you need it, so the balance builds up.</>
                : 'For costs that come up now and then, like a WOF, tyres or a service: each payday puts its share aside and it stays in the account until you need it.'}
            </span>
          </span>
        </label>
      )}

      {freq !== 'once' && (
        <label className="check-row" style={{ alignItems: 'flex-start' }}>
          <input type="checkbox" checked={envelope} disabled={aside} onChange={(e) => { setEnvelope(e.target.checked); if (e.target.checked) setAside(false); }} style={{ width: 20, height: 20, flex: 'none', marginTop: 2, accentColor: 'var(--brand)' }} />
          <span>
            Put aside for the {envOn ? spanWord(span) : 'week, fortnight or pay'}
            <span className="small muted block">
              {envOn && cents !== null && cents > 0
                ? <>This {spanWord(span)}’s budget is <b>{cash(envelopeBudget({ amount: cents, frequency: freq, envelope: span }))}</b>. Payday funds it; bank purchases that match (e.g. supermarkets for Food, fuel for Gas) count against it. What’s left at the end of the {spanWord(span)} is yours — it doesn’t roll over.</>
                : 'For everyday spending like food or gas: set a total for the week, fortnight or pay, track what is left from synced purchases, and keep any leftover as spare when it ends.'}
            </span>
          </span>
        </label>
      )}

      {envOn && (
        <label className="field">Timeframe
          <select value={span} onChange={(e) => setSpanPick(e.target.value as EnvelopeSpan)}>
            {SPANS.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
          </select>
        </label>
      )}

      {envOn && (
        <label className="field">Only purchases under (optional)
          <input inputMode="decimal" value={under} onChange={(e) => { setUnder(e.target.value); setErr(''); }} placeholder="50.00" />
          <span className="small muted">For two envelopes that use the same shops, like Scooter gas and Car gas: fills under this go here, bigger ones to the other.</span>
        </label>
      )}

      {keep && (
        <label className="field">Max saved (optional)
          <input inputMode="decimal" value={maxSaved} onChange={(e) => { setMaxSaved(e.target.value); setErr(''); }} placeholder="60.00" />
          <span className="small muted">Once this much is already aside after bills, payday stops adding more until you spend some (e.g. Haircut $60).</span>
        </label>
      )}

      <div className="form-grid">
        <label className="field">{keep || envOn ? 'Start putting aside from' : freq === 'once' ? 'Date' : 'First date'}
          <input type="date" value={start} onChange={(e) => { setStart(e.target.value); setErr(''); }} />
        </label>
        {freq !== 'once' && (
          <label className="field">{keep || envOn ? 'Stop on (optional)' : 'End date (optional)'}
            <input type="date" value={end} onChange={(e) => { setEnd(e.target.value); setErr(''); }} />
          </label>
        )}
      </div>
      {early?.gone.length && early.next ? (
        <div className="tip small" role="status">
          <span>
            Starting {withYear(start)}, it was due {fmtShort(early.gone[early.gone.length - 1])}, earlier this pay, so it counts as still to come out until the bank shows it.
            {' '}If the first one is still to come, start it on {withYear(early.next)}.
            {' '}<button type="button" className="btn small" onClick={() => setStart(early.next!)}>Start {withYear(early.next)}</button>
          </span>
        </div>
      ) : null}
      {keep ? <p className="small muted">Starts on the first payday on or after this date.</p> : null}
      {envOn && span === 'month' ? <p className="small muted">Budget runs payday to payday. Leftover when the next pay comes is spare to spend on yourself.</p> : null}
      {envOn && span !== 'month' && !dateError(start) ? <p className="small muted">Each {span} runs {WEEKDAY_NAMES[weekday(start)]} to {span === 'fortnight' ? 'the ' : ''}{WEEKDAY_NAMES[weekday(addDays(start, -1))]}{span === 'fortnight' ? ' after next' : ''}, counting from this date. Leftover when it ends is spare to spend on yourself.</p> : null}
      {!keep && !envOn && (freq === 'weekly' || freq === 'fortnightly') ? <p className="small muted">Repeats on the same weekday as the first date.</p> : null}
      {!keep && !envOn && freq === 'monthly' ? <p className="small muted">Repeats on the same day each month (or the last day in shorter months).</p> : null}
      {freq === 'once' ? <p className="small muted">With the bank connected, it stays to come until a payment named for it shows up, even weeks later (an Apple order): name it as the bank does.</p> : null}

      {freq !== 'once' && !keep && !envOn && (
        <BreaksField breaks={breaks} onChange={setBreaks} draft={breakDraft} onDraft={(d) => { setBreakDraft(d); setErr(''); }} end={end} onEnd={setEnd} />
      )}
      {freq !== 'once' && !keep && !envOn && (
        <PaidBackField drafts={backs} onChange={(d) => { setBacks(d); setErr(''); }} total={cents} open={!!shared} />
      )}

      <label className="field">{keep || envOn ? 'Kept in' : 'Comes out of'}
        <select value={acc} onChange={(e) => setAcc(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>

      <label className="field">Note (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      {weekly && (
        <label className="check-row">
          <input type="checkbox" checked={inWeeks} onChange={(e) => setInWeeks(e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--brand)' }} />
          <span>Show in "Weeks this pay" on the Planner</span>
        </label>
      )}
      {weekly && (
        <label className="field">Skip it when it lands close to payday
          <select value={skip} onChange={(e) => setSkip(e.target.value)}>
            <option value="0">Never skip</option>
            <option value="1">Skip if it's the day before payday</option>
            <option value="2">Skip if within 2 days of payday</option>
            <option value="3">Skip if within 3 days of payday</option>
          </select>
        </label>
      )}

      {err && <p className="error" role="alert">{err}</p>}

      <ModalFoot remove={item && <button className="btn ghost danger" onClick={remove}>Delete</button>}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={save}>{item ? 'Save' : 'Add'}</button>
      </ModalFoot>
    </Modal>
  );
}
