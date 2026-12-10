import { useState } from 'react';

// Whether this browser has to ask for the passcode (`budget.settings.passcode`, the same on every device).
// Each flag holds the saved passcode it was given for, so changing the passcode anywhere makes every other
// browser ask once more, and a passcode turned off and on again isn't remembered from before.
const REMEMBER = 'paydays.lock.remember'; // this browser was remembered: kept until forgotten
const OPEN = 'paydays.lock.open'; // the passcode was typed in this tab: a reload doesn't ask again

const local = () => localStorage;
const session = () => sessionStorage;
const read = (s: () => Storage, k: string) => { try { return s().getItem(k); } catch { return null; } };
const write = (s: () => Storage, k: string, v: string | null) => {
  try { if (v) s().setItem(k, v); else s().removeItem(k); } catch { /* storage blocked: it asks again next time */ }
};

/** This browser opens without asking for `passcode`. */
export const isRemembered = (passcode: string) => read(local, REMEMBER) === passcode;

/**
 * Remember this browser for `passcode` (it opens without asking), or not (it asks each time the app opens).
 * This tab stays open either way. Call it before the passcode is saved, or the app locks as it saves.
 */
export function rememberBrowser(remember: boolean, passcode: string): void {
  write(local, REMEMBER, remember ? passcode : null);
  write(session, OPEN, passcode);
}

/** The passcode is off: drop what this browser kept for it. */
export function forgetLock(): void {
  write(local, REMEMBER, null);
  write(session, OPEN, null);
}

/** Whether to show the lock screen, and what it calls once the right passcode is typed. */
export function useLock(passcode: string | undefined): { locked: boolean; open: (remember: boolean) => void } {
  const [, redraw] = useState(0);
  const locked = !!passcode && !isRemembered(passcode) && read(session, OPEN) !== passcode;
  return {
    locked,
    open: (remember) => {
      if (passcode) rememberBrowser(remember, passcode);
      redraw((n) => n + 1);
    },
  };
}
