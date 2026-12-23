import { Children, createContext, createElement, isValidElement, useContext, useRef, useState, type ReactNode } from 'react';

// ---------------------------------------------------------------------------------------------
// A page as you left it: look at another, come back, and what was open, picked or searched for still is.
// In memory only, so the app itself always opens fresh.
// ---------------------------------------------------------------------------------------------

/** What's kept, by where it is: "/accounts/rent/open". `app/route.ts` keeps how far down each page was here too. */
export const left = new Map<string, unknown>();

/** Where we are, so the same piece on two cards is kept apart. null: nothing here is kept. */
const Where = createContext<string | null>('');

/** What's inside is kept under this name: a page, a card, a tab. */
export function Place({ name, children }: { name: string; children?: ReactNode }) {
  const up = useContext(Where);
  return createElement(Where.Provider, { value: up === null ? null : `${up}/${name}` }, children);
}

/** A page's cards, each in a `Place` of its own, by its key. */
export const placed = (cards: ReactNode) => Children.toArray(cards).map((c) => (isValidElement(c) ? createElement(Place, { key: c.key, name: `${c.key}` }, c) : c));

/** Around a pop-up, which opens the same way every time. */
export const Fresh = ({ children }: { children?: ReactNode }) => createElement(Where.Provider, { value: null }, children);

/** `useState` for what's open, picked or typed on a page, kept while you look at another. `name` is its own within its `Place`; '' isn't kept. */
export function useKept<T>(name: string, start: T | (() => T)): [T, (v: T | ((was: T) => T)) => void] {
  const up = useContext(Where), key = up === null || !name ? '' : `${up}/${name}`;
  const [value, set] = useState<T>(() => (key && left.has(key) ? left.get(key) as T : start instanceof Function ? start() : start));
  const now = useRef(value); // so two changes in a row both count
  return [value, (v) => {
    now.current = typeof v === 'function' ? (v as (was: T) => T)(now.current) : v;
    if (key) left.set(key, now.current);
    set(now.current);
  }];
}
