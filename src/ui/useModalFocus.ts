import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react';

// What every pop-up (components → Modal) does with focus and the Back button, so a keyboard, a screen reader
// and a phone's Back gesture each treat it as a dialog:
// - focus moves into it (unless a box inside took it with autoFocus), Tab stays inside, and focus goes back
//   to where it was when it closes;
// - Back closes the pop-up on top instead of leaving the page: each one adds a history entry (same address)
//   and takes it off again when it's closed another way, unless the address has moved on (a link inside it).

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/**
 * Steps back we take ourselves (a pop-up closed by its X or Escape takes its entry off). One listener, there
 * before any pop-up's, eats them: counted only in a pop-up's own listener, they went uneaten with no pop-up
 * left open, and the next pop-up ignored a real Back.
 */
let ownPops = 0;
/**
 * Pop-ups that closed while another's entry was above theirs (a question asked over a form, which closes
 * with it): their entry is taken off too, once the one above has gone. Left, it made Back do nothing once.
 */
const buried = new Set<string>();
const topEntry = () => (history.state as { paydaysModal?: string } | null)?.paydaysModal;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (e) => {
    if (ownPops <= 0) return;
    ownPops--; e.stopImmediatePropagation();
    const top = topEntry();
    if (top && buried.delete(top)) { ownPops++; history.back(); }
  }, true);
}

/**
 * The second half of a double tap on what opened or closed a pop-up lands on something else: Save sits over a phone's
 * bottom bar, so the page changed. Such a tap is eaten: the same spot as the last, before you could have seen the pop-up
 * move (`moved`: when it did, which is after a slow save, not after the first tap). Elsewhere, or later, it counts.
 */
export function secondTap(last: Spot, next: Spot, at: number, moved: number): boolean {
  return at - moved < 350 && Math.hypot(next.x - last.x, next.y - last.y) < 24;
}
interface Spot { x: number; y: number }
let tap: Spot = { x: -99, y: -99 };
let moved = -1e9;
/** A pop-up is opening or closing: `Modal` says so. (Timed by the clock taps carry.) */
export const popUpMoved = () => { moved = new Event('moved').timeStamp; };
if (typeof window !== 'undefined') {
  window.addEventListener('click', (e) => {
    const next = { x: e.clientX, y: e.clientY }, again = e.isTrusted && secondTap(tap, next, e.timeStamp, moved);
    tap = next;
    if (again) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}

/** Back was pressed but the pop-up stays (you kept your unsaved work): its entry goes back on top, in place of the question's. */
export function keepEntry(id: string): void {
  const top = topEntry();
  if (top === id) return;
  const state = { ...(history.state ?? {}), paydaysModal: id };
  if (top) history.replaceState(state, ''); else history.pushState(state, '');
}

/**
 * A pop-up that has just closed, whose history entry is still there. A pop-up opening straight after (the Add
 * menu swapped for its form, or React's second run in development) takes that entry over; otherwise it's taken
 * off a moment later. Taking it off and adding one at once lost an entry, so Back then left the page.
 */
let leaving: { id: string; opener: HTMLElement | null } | null = null;

/** `withHistory` off: Back isn't the pop-up's (it has its own address, which Back already leaves). */
export function useModalFocus(panel: RefObject<HTMLElement | null>, id: string, isTop: () => boolean, onBack: () => void, active = true, withHistory = true): void {
  // What had focus as it opened: taken while drawing, before a box inside takes it (autoFocus), and once
  // (React runs effects twice in development).
  const [before] = useState(() => (typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null));
  useEffect(() => {
    if (!active) return;
    const el = panel.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const onPop = () => { if (isTop()) onBack(); };
    // Where focus goes back to: what opened it, or, when that was in the pop-up it replaced, what opened that one.
    let opener = before;
    if (withHistory) {
      const state = { ...(history.state ?? {}), paydaysModal: id };
      if (leaving) {
        if (!opener?.isConnected) opener = leaving.opener;
        leaving = null;
        history.replaceState(state, '');
      } else history.pushState(state, '');
      window.addEventListener('popstate', onPop);
    }
    return () => {
      if (withHistory) {
        window.removeEventListener('popstate', onPop);
        const top = topEntry();
        if (top === id) {
          const me = { id, opener };
          leaving = me;
          setTimeout(() => { if (leaving === me) { leaving = null; ownPops++; history.back(); } }, 0);
        } else if (top) buried.add(id);
      }
      if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
    };
    // `isTop` and `onBack` are read when Back is pressed; the pop-up's entry is made once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, id, withHistory, before]);
}

/**
 * Keys pressed in a pop-up. Tab and Shift+Tab go round its own buttons and boxes, not out to the page behind it.
 * Enter in a box does only what the box does with it: when that saves and closes the pop-up, focus is back on the button
 * that opened it before the press is over, and the same Enter would press that too: the form opened again, blank.
 */
export function popUpKeys(e: KeyboardEvent<HTMLElement>): void {
  const box = e.target as HTMLInputElement;
  if (e.key === 'Enter' && box.tagName === 'INPUT' && /^(text|number|password)$/.test(box.type) && !box.form) e.preventDefault();
  if (e.key !== 'Tab') return;
  const panel = e.currentTarget;
  if (!panel.contains(e.target as Node)) return; // from a pop-up opened over this one
  const all = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!all.length) { e.preventDefault(); return; }
  const first = all[0], last = all[all.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
