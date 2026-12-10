// The passcode the app asks for when it opens, kept scrambled: the budget (and so the private budget-data
// repo, and every device it syncs to) holds `pbkdf2$<rounds>$<salt>$<hash>`, never the digits. The rounds
// are saved with it, so a passcode set now still opens if ROUNDS changes later. This app's repo is public:
// the owner's passcode is never in it, not even scrambled (4 digits can be worked out from that).

const ROUNDS = 310_000;
// Rounds from 1,000 to 9,999,999: fewer can't be checked, and more would leave the lock screen thinking for minutes.
const SAVED = /^pbkdf2\$[1-9]\d{3,6}\$[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]+=*$/;

/** A saved passcode this app can check (`core/repair.ts` sets aside any other, so nobody is locked out). */
export const isSavedPasscode = (s: unknown): s is string => typeof s === 'string' && SAVED.test(s);

/** What's wrong with a passcode being set, for the form to say; '' when it's fine. */
export function passcodeError(code: string): string {
  return /^\d{4,}$/.test(code) ? '' : 'Use 4 or more digits.';
}

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The passcode scrambled for saving. `rounds` and `salt` are only given to check one already saved. */
export async function scramblePasscode(code: string, rounds = ROUNDS, salt = toB64(crypto.getRandomValues(new Uint8Array(16)))): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salt), iterations: rounds }, key, 256);
  return `pbkdf2$${rounds}$${salt}$${toB64(new Uint8Array(bits))}`;
}

/** Whether `code` is the passcode `saved` was made from. */
export async function passcodeMatches(code: string, saved: string): Promise<boolean> {
  if (!isSavedPasscode(saved)) return false;
  const [, rounds, salt] = saved.split('$');
  return (await scramblePasscode(code, Number(rounds), salt)) === saved;
}
