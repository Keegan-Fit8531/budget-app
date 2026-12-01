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
  it('the days between terms and the start of the year; the cost ends on the last term’s last day', () => {
    const got = timetableBreaks({ terms, holidays: [] });
    expect(got.breaks).toEqual([
      { from: '2026-01-01', to: '2026-01-19' },
      { from: '2026-04-03', to: '2026-04-19' },
      { from: '2026-07-04', to: '2026-07-19' },
      { from: '2026-09-26', to: '2026-10-11' },
    ]);
    expect(got.end).toBe('2026-12-18');
  });
  it('only part of a year: no breaks at the ends, and no end', () => {
    expect(timetableBreaks({ terms: terms.slice(1, 3), holidays: [] })).toEqual({ breaks: [{ from: '2026-07-04', to: '2026-07-19' }], end: undefined });
  });
  it('a later timetable wins where its terms run, and the cost’s other breaks stay', () => {
    const own = [{ from: '2026-12-19', to: '2027-01-19' }, { from: '2026-04-03', to: '2026-04-19' }];
    const next = { terms: [{ from: '2027-01-18', to: '2027-04-01' }], holidays: [] };
    expect(withTimetable(own, next).breaks).toEqual([{ from: '2026-04-03', to: '2026-04-19' }, { from: '2026-12-19', to: '2027-01-17' }]);
  });
  it('next year read into a cost that ended carries it on, with the summer between as a break', () => {
    const next = { terms: [{ from: '2027-01-20', to: '2027-04-09' }, { from: '2027-10-11', to: '2027-12-17' }], holidays: [] };
    const got = withTimetable([], next, '2026-12-18');
    expect(got.end).toBe('2027-12-17');
    expect(got.breaks).toEqual([{ from: '2026-12-19', to: '2027-01-19' }, { from: '2027-04-10', to: '2027-10-10' }]);
    // Part of a later year: the terms run past the old end, so it no longer ends; read before the end: it keeps it.
    expect(withTimetable([], { terms: next.terms.slice(0, 1), holidays: [] }, '2026-12-18').end).toBeUndefined();
    expect(withTimetable([], { terms: terms.slice(1, 2), holidays: [] }, '2026-12-18').end).toBe('2026-12-18');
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
