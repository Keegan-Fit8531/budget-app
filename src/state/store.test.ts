import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planSync } from '../services/sync/sync';
import { budget } from '../testing/fixtures';

// The store looks at the address as it loads (a connect link).
vi.stubGlobal('location', { hash: '' });
const { load, stamp, UNREADABLE_PREFIX } = await import('./store');

/** The browser's storage: what's kept shows as its own keys, as the real one's does. */
const storage = (): Storage => Object.create({
  getItem(this: Record<string, string>, k: string) { return this[k] ?? null; },
  setItem(this: Record<string, string>, k: string, v: string) { this[k] = v; },
});

describe('opening the saved budget', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', storage());
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  const kept = () => Object.keys(localStorage).filter((k) => k.startsWith(UNREADABLE_PREFIX)).map((k) => localStorage.getItem(k));

  it('opens it, with nothing to say', () => {
    localStorage.setItem('paydays.budget.v1', JSON.stringify(budget()));
    const got = load();
    expect(got.budget.items.length).toBe(budget().items.length);
    expect(got.notes).toEqual([]);
    expect(kept()).toEqual([]);
  });

  it.each([
    ['cut off', JSON.stringify(budget()).slice(0, 200)],
    ['not a budget', '{}'],
    ['saved by a later version of the app', JSON.stringify({ ...budget(), version: 2 })],
  ])('one it can’t open (%s) is kept as it was, and it says so', (_, raw) => {
    localStorage.setItem('paydays.budget.v1', raw);
    const got = load();
    expect(got.budget.items).toEqual([]); // a blank one
    expect(got.notes).toHaveLength(1);
    expect(kept()).toEqual([raw]);
  });
});

describe('stamping a change, on a phone whose clock is four minutes behind the laptop’s', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const at = (time: string) => vi.setSystemTime(new Date(`2026-12-23T${time}Z`));

  it('it’s later than the copy it was made from, so the laptop takes it instead of putting its own back', () => {
    at('10:05:00');
    const laptop = stamp(budget());
    at('10:01:30');
    const phone = stamp(structuredClone(laptop));
    expect(planSync(laptop, { budget: phone, sha: 'v2' }, { sha: 'v1', updatedAt: laptop.updatedAt })).toEqual({ take: 'remote', keepLocal: false });
  });

  it('putting back an older copy is later than what it replaced', () => {
    at('09:00:00');
    const old = stamp(budget());
    at('10:05:00');
    const laptop = stamp(budget());
    at('10:01:30');
    expect(stamp(structuredClone(old), laptop).updatedAt! > laptop.updatedAt!).toBe(true);
  });

  it('what the app does by itself (the bank’s news) isn’t newer than a change made by hand on another device', () => {
    // A laptop opened after three weeks: the bank answered before GitHub, and its old budget replaced the phone's.
    at('10:05:00.250');
    const old = { ...budget(), updatedAt: '2026-12-02T09:00:00.000Z' }, phone = { ...budget(), updatedAt: '2026-12-22T09:00:00.000Z' };
    const laptop = stamp(structuredClone(old), old, 'auto');
    const base = { sha: 'v1', updatedAt: old.updatedAt };
    expect(planSync(laptop, { budget: phone, sha: 'v2' }, base)).toMatchObject({ take: 'remote' });
    // Nothing changed anywhere else: it's saved to the repo, and the other device takes it.
    expect(planSync(laptop, { budget: old, sha: 'v1' }, base)).toEqual({ take: 'local', keepRemote: false });
    expect(planSync(old, { budget: laptop, sha: 'v2' }, base)).toEqual({ take: 'remote', keepLocal: false });
  });

  it('is the time now otherwise', () => {
    at('10:05:00');
    expect(stamp(budget()).updatedAt).toBe('2026-12-23T10:05:00.000Z');
    expect(stamp({ ...budget(), updatedAt: '2026-12-22T00:00:00.000Z' }).updatedAt).toBe('2026-12-23T10:05:00.000Z');
  });
});
