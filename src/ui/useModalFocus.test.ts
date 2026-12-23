import { describe, expect, it } from 'vitest';
import type { KeyboardEvent } from 'react';
import * as focus from './useModalFocus';

/** Press a key with focus on this, inside a pop-up: does the browser go on to do anything with it itself? */
const browserActs = (key: string, target: object) => {
  let acts = true;
  const press = { key, target, currentTarget: { contains: () => false }, preventDefault: () => { acts = false; } };
  focus.popUpKeys(press as unknown as KeyboardEvent<HTMLElement>);
  return acts;
};
const box = (type: string, form: object | null = null) => ({ tagName: 'INPUT', type, form });

describe('keys in a pop-up', () => {
  it('Enter in a box is over once the box has used it, so it can’t press the button focus goes back to', () => {
    expect(browserActs('Enter', box('text'))).toBe(false);
    expect(browserActs('Enter', box('number'))).toBe(false);
  });

  it('Enter still works everywhere else: a button, a new line, a date’s or a file’s own picker, a form that submits', () => {
    expect(browserActs('Enter', { tagName: 'BUTTON', type: 'button', form: null })).toBe(true);
    expect(browserActs('Enter', { tagName: 'TEXTAREA', type: 'textarea', form: null })).toBe(true);
    expect(browserActs('Enter', box('date'))).toBe(true);
    expect(browserActs('Enter', box('file'))).toBe(true);
    expect(browserActs('Enter', box('password', {}))).toBe(true);
    expect(browserActs('a', box('text'))).toBe(true);
  });
});
