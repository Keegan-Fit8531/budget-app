import { describe, expect, it } from 'vitest';
import { isSavedPasscode, passcodeError, passcodeMatches, scramblePasscode } from './passcode';
import { repairBudget } from './repair';
import { budget } from '../testing/fixtures';

describe('the passcode', () => {
  it('is saved scrambled, and only the same digits match it', async () => {
    const saved = await scramblePasscode('2580');
    expect(saved).not.toContain('2580');
    expect(isSavedPasscode(saved)).toBe(true);
    expect(await passcodeMatches('2580', saved)).toBe(true);
    expect(await passcodeMatches('2581', saved)).toBe(false);
    expect(await passcodeMatches('', saved)).toBe(false);
  });

  it('is scrambled differently each time it is set, so the same digits on two budgets look unrelated', async () => {
    const [a, b] = [await scramblePasscode('1111', 1000), await scramblePasscode('1111', 1000)];
    expect(a).not.toBe(b);
    expect(await passcodeMatches('1111', a)).toBe(true);
    expect(await passcodeMatches('1111', b)).toBe(true);
  });

  it('still opens with the rounds it was saved with', async () => {
    const saved = await scramblePasscode('4321', 2000);
    expect(saved.startsWith('pbkdf2$2000$')).toBe(true);
    expect(await passcodeMatches('4321', saved)).toBe(true);
  });

  it('is 4 or more digits', () => {
    for (const bad of ['', '123', '12a4', '12 34']) expect(passcodeError(bad), bad).not.toBe('');
    for (const ok of ['1234', '000000', '1234567890']) expect(passcodeError(ok), ok).toBe('');
  });

  it('a saved one that can’t be checked is turned off with a note, never left to lock the owner out', async () => {
    for (const bad of ['1234', 'pbkdf2$0$abc$def', 'pbkdf2$310000$$', { hash: 'x' }]) {
      const b = budget();
      (b.settings as { passcode?: unknown }).passcode = bad;
      expect(await passcodeMatches('1234', String(bad))).toBe(false);
      expect(repairBudget(b).join(' '), JSON.stringify(bad)).toMatch(/passcode/);
      expect(b.settings.passcode).toBeUndefined();
    }
    const ok = budget();
    ok.settings.passcode = await scramblePasscode('1234', 1000);
    expect(repairBudget(ok)).toEqual([]);
    expect(ok.settings.passcode).toBeDefined();
  });
});
