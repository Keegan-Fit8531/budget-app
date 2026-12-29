import { describe, expect, it } from 'vitest';
import { axisMoney, axisSteps, axisY, columnPath, labelled, stretches } from './chart';

describe('what the charts share', () => {
  it('an axis goes from $0 to a round amount just over the biggest, in up to 4 round steps', () => {
    expect(axisSteps(0, 0)).toEqual([0, 25000, 50000, 75000, 100000]);
    expect(axisSteps(0, 40001)).toEqual([0, 20000, 40000, 60000]);
    expect(axisSteps(0, 113000, 2)).toEqual([0, 100000, 200000]);
    for (let v = 1; v < 3e9; v = Math.ceil(v * 1.37)) {
      const at = axisSteps(0, v), top = at[at.length - 1], step = at[1];
      expect(at[0], `${v}`).toBe(0);
      expect(at.length, `${v}`).toBeLessThanOrEqual(5);
      expect(top, `${v}`).toBeGreaterThanOrEqual(v);
      // It fills the chart: a step less wouldn't reach.
      expect(top - step, `${v}`).toBeLessThan(v);
    }
  });

  it('an axis goes under $0 as far as it has to, with $0 still marked', () => {
    expect(axisSteps(-30000, 200000)).toEqual([-50000, 0, 50000, 100000, 150000, 200000]);
    expect(axisSteps(-600000, 0)).toEqual([-600000, -400000, -200000, 0]);
    for (const [min, max] of [[-1, 900], [-90000, 100], [-123456, 654321], [-654321, 123456], [-500, 500]]) {
      const at = axisSteps(min, max);
      expect(at).toContain(0);
      expect(at.length, `${min} to ${max}`).toBeLessThanOrEqual(6);
      expect(at[0]).toBeLessThanOrEqual(min);
      expect(at[at.length - 1]).toBeGreaterThanOrEqual(max);
    }
  });

  it('puts an amount in its place on the axis', () => {
    const y = axisY([-100, 0, 100, 200], 10, 310);
    expect([-100, 0, 50, 200].map(y)).toEqual([310, 210, 160, 10]);
  });

  it('dates go under the first and last points, and those between with room to spare', () => {
    expect(labelled(4, 70, 46)).toEqual([0, 1, 2, 3]);
    expect(labelled(25, 9, 46)).toEqual([0, 6, 12, 18, 24]);
    expect(labelled(12, 20, 46)).toEqual([0, 3, 6, 11]); // 9 is too near the last
    expect(labelled(2, 200, 46)).toEqual([0, 1]);
    for (const [count, step] of [[61, 3.6], [37, 6], [13, 18], [5, 53]]) {
      const at = labelled(count, step, 46);
      expect(at.slice(1).every((x, i) => (x - at[i]) * step >= 46), `${count} points`).toBe(true);
    }
  });

  it('a line that goes under $0 is cut where it crosses, so only the part under it is red', () => {
    const y = (v: number) => 100 - v;
    const [over, under, ...rest] = stretches([{ x: 0, v: 50 }, { x: 10, v: 30 }, { x: 20, v: -30 }, { x: 30, v: -40 }], y);
    expect(rest).toEqual([]);
    expect(over).toEqual({ under: false, line: 'M0.0,50.0L10.0,70.0L15.0,100.0', area: 'M0.0,50.0L10.0,70.0L15.0,100.0V100.0H0.0Z' });
    expect(under).toEqual({ under: true, line: 'M15.0,100.0L20.0,130.0L30.0,140.0', area: 'M15.0,100.0L20.0,130.0L30.0,140.0V100.0H15.0Z' });
    // Never under it: one line, with a touch of $0 in it.
    expect(stretches([{ x: 0, v: 5 }, { x: 1, v: 0 }, { x: 2, v: 5 }], y).map((s) => s.under)).toEqual([false]);
    // Down through a point at $0, and up again.
    expect(stretches([{ x: 0, v: 5 }, { x: 1, v: 0 }, { x: 2, v: -5 }, { x: 3, v: 0 }, { x: 4, v: 5 }], y).map((s) => [s.under, s.line]))
      .toEqual([[false, 'M0.0,95.0L1.0,100.0L1.0,100.0'], [true, 'M1.0,100.0L2.0,105.0L3.0,100.0L3.0,100.0'], [false, 'M3.0,100.0L4.0,95.0']]);
  });

  it('an axis figure is short, and a negative one says so', () => {
    expect([0, 150000, 999900, 1000000, 1250000, 3076600, -30000, -1500000].map(axisMoney)).toEqual(['$0', '$1,500', '$9,999', '$10K', '$12.5K', '$30.8K', '−$300', '−$15K']);
  });

  it('a column stands on its base, no longer than its amount, with its end rounded', () => {
    expect(columnPath(50, 20, 100, 164)).toBe('M40,164V104Q40,100 44,100H56Q60,100 60,104V164Z');
    // Too short to round by 4: only as far as it's tall. Too thin: by half its width.
    expect(columnPath(50, 20, 162, 164)).toBe('M40,164V164Q40,162 42,162H58Q60,162 60,164V164Z');
    expect(columnPath(50, 2, 100, 164)).toBe('M49,164V101Q49,100 50,100H50Q51,100 51,101V164Z');
    // Money going out hangs down from $0.
    expect(columnPath(50, 20, 164, 100)).toBe('M40,100V160Q40,164 44,164H56Q60,164 60,160V100Z');
  });
});
