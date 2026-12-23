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

describe('a double tap on what opened or closed a pop-up', () => {
  const save = { x: 340, y: 800 }, went = 5000;
  it('its second half isn’t a tap on what was behind: the same spot, as the pop-up goes', () => {
    expect(focus.secondTap(save, { x: 340, y: 800 }, went + 150, went)).toBe(true);
    expect(focus.secondTap(save, { x: 348, y: 791 }, went + 300, went)).toBe(true);
    expect(focus.secondTap(save, save, went - 200, went)).toBe(true); // made while a slow save was still running
  });
  it('a tap somewhere else, or a moment later, counts', () => {
    expect(focus.secondTap(save, { x: 200, y: 800 }, went + 150, went)).toBe(false);
    expect(focus.secondTap(save, save, went + 600, went)).toBe(false);
  });
});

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
