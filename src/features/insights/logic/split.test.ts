import { describe, expect, it } from 'vitest';
import { budget } from '../../../testing/fixtures';
import { periodContaining } from '../../../engine/periods';
import { paySplit } from './split';

describe('paySplit', () => {
  const b = budget();
  const period = periodContaining('2026-11-25', b.settings);

  it('gives the pay account what is left, so the accounts add up to pay', () => {
    const s = paySplit(b, period, 'period');
    expect(s.pay).toBe(500000);
    expect(s.perAccount.reduce((t, x) => t + x.amount, 0)).toBe(500000);
    expect(s.byBucket.reduce((t, x) => t + x.amount, 0)).toBe(s.byGroup.filter((g) => g.group.bucket).reduce((t, g) => t + g.amount, 0));
  });

  it('says how far a bucket is off its target, in the view', () => {
    const s = paySplit(b, period, 'period');
    for (const t of s.tips) expect(t).toMatch(/target/);
    expect(paySplit(b, period, 'week').per).toBe('a week');
    expect(paySplit(b, period, 'week').pay).toBe(Math.round((500000 * 7) / period.days));
  });
});
