import { useRef, useState } from 'react';
import { fmtShort, fmtSpan } from '../core/dates';
import { errorMessage, ReaderError } from '../services/reader/errors';
import { readTimetable, withTimetable } from '../services/reader/timetable';
import type { DateRange } from '../core/types';
import { Disclosure } from '../ui/components';
import { Icon } from '../ui/Icon';

/** "3 Apr to 19 Apr 2026", or "19 Dec 2026 to 19 Jan 2027" across a new year. */
export const breakLabel = (r: DateRange): string => (r.from.slice(0, 4) === r.to.slice(0, 4) ? `${fmtSpan(r.from, r.to)} ${r.to.slice(0, 4)}` : fmtSpan(r.from, r.to));

/** The breaks with the one being typed added, sorted; or why it can't be added. Nothing typed: as they are. */
export function withDraft(breaks: DateRange[], draft: { from: string; to: string }): DateRange[] | string {
  if (!draft.from && !draft.to) return breaks;
  if (!draft.from || !draft.to) return 'Pick the first and last day of the break.';
  if (draft.to < draft.from) return 'The break’s last day is before its first day.';
  return [...breaks, { from: draft.from, to: draft.to }].sort((a, b) => (a.from < b.from ? -1 : 1));
}

/**
 * A cost's breaks (school holidays for kindergarten fees): it doesn't come out on any day from the first
 * to the last day of a break. Used by `ItemModal.tsx` for ordinary costs that repeat; the break being typed
 * (`draft`) is kept there too, so Save includes it without pressing Add break.
 */
export function BreaksField({ breaks, onChange, draft, onDraft }: {
  breaks: DateRange[]; onChange: (next: DateRange[]) => void;
  draft: DateRange; onDraft: (d: DateRange) => void;
}) {
  const [err, setErr] = useState('');
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const { from, to } = draft;

  // A photo or PDF of the term dates, read by Gemini: the days between terms become breaks, shown here to check before Save.
  async function readFile(file: File) {
    setReading(true); setErr(''); setReadNote('');
    try {
      const t = await readTimetable(file);
      const got = withTimetable(breaks, t);
      onChange(got.breaks);
      const terms = t.terms.length;
      setReadNote(`Read ${terms ? `${terms} term${terms === 1 ? '' : 's'}` : 'the holidays'}. Check the breaks above, then Save.${got.guessed ? ` The summer break to ${fmtShort(got.guessed.to)} ${got.guessed.to.slice(0, 4)} is a guess from this year’s first term: read next year’s timetable when it’s out.` : ''}`);
    } catch (e) {
      const m = e instanceof ReaderError ? errorMessage(e) : { title: 'Something went wrong.', body: 'Try again.' };
      setErr(e instanceof ReaderError && e.kind === 'unusable' && e.detail ? e.detail : `${m.title} ${m.body}`);
    } finally { setReading(false); }
  }

  function add() {
    const next = from || to ? withDraft(breaks, draft) : 'Pick the first and last day of the break.';
    if (typeof next === 'string') return setErr(next);
    onChange(next);
    onDraft({ from: '', to: '' }); setErr('');
  }

  return (
    <Disclosure title="Breaks (e.g. school holidays)" meta={breaks.length || undefined}>
      <div className="stack gap-8">
        <p className="small muted">It doesn’t come out on any day from the first to the last day of a break, like kindergarten fees in the holidays. Read a timetable: a screenshot or PDF of the term dates; the days between terms become breaks.</p>
        {breaks.map((r) => (
          <div key={`${r.from}-${r.to}`} className="row gap-8 nowrap">
            <span className="grow">{breakLabel(r)}</span>
            <button className="icon-btn" aria-label={`Remove the break ${breakLabel(r)}`} onClick={() => onChange(breaks.filter((x) => x !== r))}><Icon name="x" /></button>
          </div>
        ))}
        <div className="form-grid">
          <label className="field">First day off
            <input type="date" value={from} onChange={(e) => { onDraft({ from: e.target.value, to }); setErr(''); }} />
          </label>
          <label className="field">Last day off
            <input type="date" value={to} min={from || undefined} onChange={(e) => { onDraft({ from, to: e.target.value }); setErr(''); }} />
          </label>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        {readNote && <p className="small muted" role="status">{readNote}</p>}
        <div className="row gap-8">
          <button className="btn small" onClick={add}><Icon name="plus" size={14} /> Add break</button>
          <button className="btn small ghost" disabled={reading} onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size={14} /> {reading ? 'Reading…' : 'Read a timetable'}
          </button>
          <input ref={fileRef} type="file" accept="application/pdf,image/*" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readFile(f); }} />
        </div>
      </div>
    </Disclosure>
  );
}
