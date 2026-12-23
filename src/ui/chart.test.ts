import { describe, expect, it } from 'vitest';
import { axisMoney, columnPath, niceMax } from './chart';

describe('what the charts share', () => {
  it('the top of an axis is a round amount no lower than the biggest, with round quarters below it', () => {
    expect(niceMax(0)).toBe(100000);
    expect(niceMax(-500)).toBe(100000);
    expect([30000, 40000, 40001, 123456, 4000000, 4000100].map(niceMax)).toEqual([40000, 40000, 80000, 400000, 4000000, 8000000]);
    for (let v = 1; v < 3e9; v = Math.ceil(v * 1.37)) {
      const top = niceMax(v);
      expect(top, `${v}`).toBeGreaterThanOrEqual(v);
      expect(top, `${v}`).toBeLessThanOrEqual(v * 4);
    }
  });

  it('an axis figure is short, and a negative one says so', () => {
    expect([0, 150000, 999900, 1000000, 1250000, -30000, -1500000].map(axisMoney)).toEqual(['$0', '$1,500', '$9,999', '$10K', '$13K', '−$300', '−$15K']);
  });

  it('a column stands on its base, no taller than its amount, with its top rounded', () => {
    expect(columnPath(50, 20, 100, 164)).toBe('M40,164V104Q40,100 44,100H56Q60,100 60,104V164Z');
    // Too short to round by 4: only as far as it's tall.
    expect(columnPath(50, 20, 162, 164)).toBe('M40,164V164Q40,162 42,162H58Q60,162 60,164V164Z');
  });
});
