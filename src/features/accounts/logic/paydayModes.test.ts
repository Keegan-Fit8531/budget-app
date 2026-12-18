import { describe, expect, it } from 'vitest';
import { depositFor } from '../../../engine/balances/deposits';
import { foodGasBudget } from '../../../testing/fixtures';
import { modeOutlook } from './paydayModes';

const today = '2026-11-23';

describe('what each payday mode would send', () => {
  it('a row per mode over the next 4 pays: the one in use is what payday sends, the others differ where the mode does', () => {
    const b = foodGasBudget();
    b.split.find((l) => l.accountId === 'food')!.mode = 'smooth';
    const o = modeOutlook(b, 'food', ['smooth', 'exact'], today);
    expect(o.inUse).toBe('smooth');
    expect(o.pays).toHaveLength(4);
    expect(o.rows.map((r) => r.mode)).toEqual(['smooth', 'exact']);
    expect(o.rows[0].amounts).toEqual(o.pays.map((p) => depositFor(b, 'food', p, today)));
    // This pay's costs follows the Food shop Thursdays (4 or 5 a pay), so it isn't level as the Level amount is.
    const exact = o.rows[1].amounts;
    expect(new Set(exact).size).toBeGreaterThan(1);
    expect(exact).not.toEqual(o.rows[0].amounts);
    expect(o.notes).toEqual([]);
  });

  it('a one-pay change shows on the mode in use only, starred with why; another mode is worked out without it', () => {
    const b = foodGasBudget();
    b.split.find((l) => l.accountId === 'food')!.mode = 'smooth';
    const plain = modeOutlook(b, 'food', ['smooth', 'exact'], today);
    const [p1, p2] = plain.pays;
    b.overrides = { [p1.start]: { food: 12300 }, [p2.start]: { food: 45600 } };
    b.autoBalanced = { [p2.start]: { food: { prev: null, to: 45600, reason: 'Already has more in it than it needs.' } } };
    const o = modeOutlook(b, 'food', ['smooth', 'exact'], today);
    expect(o.rows[0].amounts.slice(0, 2)).toEqual([12300, 45600]);
    expect(o.rows[1].amounts).toEqual(plain.rows[1].amounts); // This pay's costs as choosing it would leave it: the changes dropped
    expect(o.notes.map((n) => [n.start, n.sends, n.why])).toEqual([
      [p1.start, 12300, 'Set for this pay only.'],
      [p2.start, 45600, 'Balancing: Already has more in it than it needs.'],
    ]);
    // Its own amount: what it would send without this pay's change (the later pay's set amount still counts).
    const without = structuredClone(b);
    delete without.overrides![p1.start];
    expect(o.notes[0].own).toBe(depositFor(without, 'food', p1, today));
  });
});
