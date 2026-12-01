import { describe, expect, it, vi } from 'vitest';
import { parseTimetable, readTimetable, timetableBreaks, withTimetable } from './timetable';
import { writeReaderConfig } from './config';

// A kindergarten's term list for a year, as a timetable screenshot gives it (heading "2026 Term Dates").
const terms = [
  { from: '2026-01-20', to: '2026-04-02' },
  { from: '2026-04-20', to: '2026-07-03' },
  { from: '2026-07-20', to: '2026-09-25' },
  { from: '2026-10-12', to: '2026-12-18' },
];

describe('a term timetable becomes breaks', () => {
  it('the days between terms, the start of the year, and a guessed summer break to next year', () => {
    const got = timetableBreaks({ terms, holidays: [] });
    expect(got.breaks).toEqual([
      { from: '2026-01-01', to: '2026-01-19' },
      { from: '2026-04-03', to: '2026-04-19' },
      { from: '2026-07-04', to: '2026-07-19' },
      { from: '2026-09-26', to: '2026-10-11' },
      { from: '2026-12-19', to: '2027-01-19' },
    ]);
    expect(got.guessed).toEqual({ from: '2026-12-19', to: '2027-01-19' });
  });
  it('only part of a year: no guesses at the ends', () => {
    expect(timetableBreaks({ terms: terms.slice(1, 3), holidays: [] })).toEqual({ breaks: [{ from: '2026-07-04', to: '2026-07-19' }], guessed: undefined });
  });
  it('a later timetable wins where its terms run, and the cost’s other breaks stay', () => {
    const own = [{ from: '2026-12-19', to: '2027-01-19' }, { from: '2026-04-03', to: '2026-04-19' }];
    const next = { terms: [{ from: '2027-01-18', to: '2027-04-01' }], holidays: [] };
    expect(withTimetable(own, next).breaks).toEqual([{ from: '2026-04-03', to: '2026-04-19' }, { from: '2026-12-19', to: '2027-01-17' }]);
  });
  it('keeps only real dates in order from the answer', () => {
    expect(parseTimetable(JSON.stringify({ terms: [{ from: '2026-04-20', to: '2026-07-03' }, { from: '2026-13-01', to: '2026-14-01' }, { from: '2026-05-01', to: '2026-04-01' }], holidays: [] })))
      .toEqual({ terms: [{ from: '2026-04-20', to: '2026-07-03' }], holidays: [] });
    expect(parseTimetable('not json')).toEqual({ terms: [], holidays: [] });
  });
  it('without a Gemini key it says to set one up; nothing found says so', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const file = new File(['x'], 'terms.pdf', { type: 'application/pdf' });
    await expect(readTimetable(file)).rejects.toMatchObject({ kind: 'no_key' });
    writeReaderConfig({ provider: 'gemini', key: 'test-key-123456' });
    const empty = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"terms":[],"holidays":[]}' }] } }] }))) as unknown as typeof fetch;
    await expect(readTimetable(file, empty)).rejects.toMatchObject({ kind: 'unusable' });
    vi.unstubAllGlobals();
  });
});
