import { describe, expect, it, vi } from 'vitest';
import { remember } from './remember';

describe('remember: a small job done once for each text', () => {
  it('asks once, and gives the same answer again, even when the answer is nothing', () => {
    const work = vi.fn((text: string) => (text === 'no number' ? undefined : text.length));
    const length = remember(work);
    expect([length('four'), length('four'), length('no number'), length('no number'), length('')]).toEqual([4, 4, undefined, undefined, 0]);
    expect(work).toHaveBeenCalledTimes(3);
  });

  it('starts again rather than growing for ever in an app left open', () => {
    const work = vi.fn((text: string) => text);
    const same = remember(work);
    for (let i = 0; i <= 20_000; i++) same(`${i}`);
    expect(same('0')).toBe('0');
    expect(work).toHaveBeenCalledTimes(20_002); // each once, and the first a second time
  });
});
