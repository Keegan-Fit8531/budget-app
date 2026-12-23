import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { left } from '../ui/kept';

const address = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
/** Deposits is a pop-up on Accounts: #/accounts/deposits/<account>, and older #/deposits/<account> links too. */
const pageOf = ([first = 'planner']: string[]) => (first === 'deposits' ? 'accounts' : first);

/** The page to show, and the rest of its address. A page opens as far down as you left it, with what was open on it (`ui/kept.ts`); a new one at its top. */
export function useRoute(): [page: string, rest: string[]] {
  const [parts, setParts] = useState(address);
  useEffect(() => {
    const on = () => setParts(address());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const page = pageOf(parts), place = `/${page}`, opening = useRef(true);
  useLayoutEffect(() => {
    if (!opening.current) window.scrollTo(0, (left.get(place) as number | undefined) ?? 0);
    opening.current = false;
    // On Back the address changes, and the browser can scroll, while the page you're leaving is still drawn: that isn't where you left it.
    const on = () => { if (pageOf(address()) === page) left.set(place, window.scrollY); };
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [page, place]);
  return [page, parts[0] === 'deposits' ? parts : parts.slice(1)];
}
