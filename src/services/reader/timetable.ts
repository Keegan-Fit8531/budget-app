import { addDays } from '../../core/dates';
import { isDay } from '../../core/repair';
import type { DateRange } from '../../core/types';
import { modelOf, readReaderConfig } from './config';
import { ReaderError } from './errors';

// ---------------------------------------------------------------------------------------------
// Reading a term timetable (a kindergarten's or school's term dates, a photo or PDF) into a cost's
// breaks: the days between terms. Gemini reads only the terms; the breaks are worked out here, so the
// rules are tested. Nothing is saved: the cost pop-up shows the breaks to check before Save.
// ---------------------------------------------------------------------------------------------

export const TIMETABLE_INSTRUCTIONS = `You read a New Zealand kindergarten, preschool or school term timetable (a screenshot, photo or PDF).
List every term with its first and last day, as YYYY-MM-DD. Dates often leave out the year: use the year the timetable is for (its heading, e.g. "2026 Term Dates"), not the date the page was posted or printed.
If it lists holidays or term breaks instead of terms, give those as holidays. Leave out single closed days (public holidays, teacher-only days).
If you can't find term dates, answer with empty lists.`;

const RANGE = { type: 'OBJECT', properties: { from: { type: 'STRING' }, to: { type: 'STRING' } }, required: ['from', 'to'] };
const SCHEMA = {
  type: 'OBJECT',
  properties: { terms: { type: 'ARRAY', items: RANGE }, holidays: { type: 'ARRAY', items: RANGE } },
  required: ['terms', 'holidays'],
};

export interface Timetable { terms: DateRange[]; holidays: DateRange[] }

const ranges = (list: unknown): DateRange[] => (Array.isArray(list) ? list : [])
  .filter((r): r is DateRange => isDay(r?.from) && isDay(r?.to) && r.from <= r.to)
  .map((r) => ({ from: r.from, to: r.to }))
  .sort((a, b) => (a.from < b.from ? -1 : 1));

/** Gemini's answer, keeping only real date ranges in order. */
export function parseTimetable(text: string | undefined): Timetable {
  try {
    const body = JSON.parse(text ?? '') as { terms?: unknown; holidays?: unknown };
    return { terms: ranges(body.terms), holidays: ranges(body.holidays) };
  } catch {
    return { terms: [], holidays: [] };
  }
}

/** Ranges sorted, with overlapping or touching ones joined. */
export function joinRanges(list: DateRange[]): DateRange[] {
  const out: DateRange[] = [];
  for (const r of [...list].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    const last = out[out.length - 1];
    if (last && r.from <= addDays(last.to, 1)) { if (r.to > last.to) last.to = r.to; } else out.push({ ...r });
  }
  return out;
}

/** `list` with the days inside `keep` taken out (a break cut where a term now starts). */
function cut(list: DateRange[], keep: DateRange[]): DateRange[] {
  let out = list.map((r) => ({ ...r }));
  for (const k of keep) {
    out = out.flatMap((r) => {
      if (r.to < k.from || r.from > k.to) return [r];
      const parts: DateRange[] = [];
      if (r.from < k.from) parts.push({ from: r.from, to: addDays(k.from, -1) });
      if (r.to > k.to) parts.push({ from: addDays(k.to, 1), to: r.to });
      return parts;
    });
  }
  return out;
}

/**
 * The breaks a timetable gives: the gaps between terms, its holidays, and the summer holidays at each end.
 * Before a Term 1 in January or February: from 1 January. After a term ending in December: up to the day
 * before the same date as this Term 1 next year (`guessed`, as next year's dates aren't out yet).
 */
export function timetableBreaks(t: Timetable): { breaks: DateRange[]; guessed?: DateRange } {
  const terms = joinRanges(t.terms);
  const out: DateRange[] = [...t.holidays];
  for (let i = 1; i < terms.length; i++) out.push({ from: addDays(terms[i - 1].to, 1), to: addDays(terms[i].from, -1) });
  let guessed: DateRange | undefined;
  const first = terms[0];
  const last = terms[terms.length - 1];
  if (first && Number(first.from.slice(5, 7)) <= 2 && first.from.slice(5) !== '01-01') out.push({ from: `${first.from.slice(0, 4)}-01-01`, to: addDays(first.from, -1) });
  if (last && last.to.slice(5, 7) === '12' && first && Number(first.from.slice(5, 7)) <= 2) {
    const year = Number(last.to.slice(0, 4)) + 1;
    const next = `${year}${first.from.slice(4)}`;
    guessed = { from: addDays(last.to, 1), to: addDays(isDay(next) ? next : `${year}-02-28`, -1) }; // 29 Feb → 28th
    out.push(guessed);
  }
  return { breaks: joinRanges(cut(out, terms)), guessed };
}

/** A cost's breaks after reading a timetable: its own, cut back wherever a term now runs, joined with the timetable's. */
export function withTimetable(existing: DateRange[], t: Timetable): { breaks: DateRange[]; guessed?: DateRange } {
  const read = timetableBreaks(t);
  return { breaks: joinRanges([...cut(existing, t.terms), ...read.breaks]), guessed: read.guessed };
}

/** Read a timetable photo or PDF with Gemini (the key from Settings → Reading documents). Throws a ReaderError when it can't. */
export async function readTimetable(file: File, fetchImpl?: typeof fetch): Promise<Timetable> {
  const conf = readReaderConfig();
  if (!conf) throw new ReaderError('no_key');
  // Loaded only now, so the reader's code stays out of the app's first load (as job.ts does).
  const [{ call }, { prepareFile }] = await Promise.all([import('./gemini'), import('./prepare')]);
  const f = await prepareFile(file);
  const r = await call({ key: conf.key, model: modelOf(conf) }, {
    systemInstruction: { parts: [{ text: TIMETABLE_INSTRUCTIONS }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: f.mimeType, data: f.base64 } }, { text: 'The term dates in this timetable.' }] }],
    generationConfig: { responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: SCHEMA } }, maxOutputTokens: 4096 },
  }, fetchImpl);
  const t = parseTimetable(r.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join(''));
  if (!t.terms.length && !t.holidays.length) throw new ReaderError('unusable', { detail: 'No term dates found in that.' });
  return t;
}
