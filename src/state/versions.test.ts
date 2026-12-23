import { describe, expect, it } from 'vitest';
import { KEEP_DAYS, localDay, morningCopy, needsCopy, ownCopies, toForget, type CopyInfo } from './versions';

describe('saved copies', () => {
  it('one a day: a copy is taken only if there isn’t one for today yet', () => {
    const now = new Date(2026, 10, 16, 21, 0);
    expect(needsCopy([], now)).toBe(true);
    expect(needsCopy([new Date(2026, 10, 15, 23, 59).toISOString()], now)).toBe(true);
    expect(needsCopy([new Date(2026, 10, 16, 0, 5).toISOString()], now)).toBe(false);
    expect(localDay(now)).toBe('2026-11-16');
  });

  describe('this morning’s copy: this budget, as it was before today’s first change', () => {
    const now = new Date(2027, 0, 19, 18, 0);
    const copy = (day: number, hour: number, kind?: CopyInfo['kind']): CopyInfo => ({ at: new Date(2027, 0, day, hour).toISOString(), summary: '', ...(kind ? { kind } : {}) });

    it('is today’s, never an earlier day’s: nothing has changed today until there is one', () => {
      const today = copy(19, 9), yesterday = copy(18, 9);
      expect(morningCopy([today, yesterday], now)).toBe(today);
      expect(morningCopy([yesterday], now)).toBeUndefined();
    });

    it('isn’t of a budget this one took the place of (a new phone’s blank one, a laptop’s old one)', () => {
      const before = copy(19, 8), replaced = copy(19, 9, 'replaced');
      expect(morningCopy([replaced], now)).toBeUndefined();
      expect(morningCopy([replaced, before], now)).toBeUndefined(); // from before it was replaced: the other budget's
      // The first change after it came: a copy is still to be taken, and that one counts.
      expect(needsCopy(ownCopies([replaced, before]).map((c) => c.at), now)).toBe(true);
      const after = copy(19, 10);
      expect(morningCopy([after, replaced, before], now)).toBe(after);
    });

    it('isn’t another browser’s, kept when both had changed', () => {
      const mine = copy(19, 8), theirs = copy(19, 9, 'other');
      expect(morningCopy([theirs, mine], now)).toBe(mine);
      expect(needsCopy(ownCopies([theirs, mine]).map((c) => c.at), now)).toBe(false);
    });
  });

  it('kept for 3 months, then forgotten', () => {
    const now = new Date(2026, 10, 16, 12, 0);
    const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
    expect(KEEP_DAYS).toBe(90);
    expect(toForget([daysAgo(1), daysAgo(89), daysAgo(91), daysAgo(200)], now)).toEqual([daysAgo(91), daysAgo(200)]);
  });
});
