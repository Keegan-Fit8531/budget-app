import { createContext, useContext, useEffect, useState } from 'react';

// What's typed and not saved. A pop-up closes on Back, a swipe from the edge of a phone, so closing it any way but its
// own buttons asks first when it holds unsaved work (`Modal` in components.tsx does the asking).

/** How a form inside a pop-up tells that pop-up it holds unsaved work. */
export const ReportDirty = createContext<((dirty: boolean) => void) | null>(null);

/** Tells the pop-up around this whether there's unsaved work here (`on`: off for a pop-up of its own). */
export function useReport(dirty: boolean, on = true): void {
  const report = useContext(ReportDirty);
  useEffect(() => {
    if (!on || !report) return;
    report(dirty);
    return () => report(false);
  }, [on, report, dirty]);
}

/** Whether a form's values differ from what it opened with: its `Modal`'s `dirty`. */
export function useChanged(values: unknown): boolean {
  const now = JSON.stringify(values);
  const [first] = useState(now);
  return now !== first;
}

/** For a form with a Save button but no `Modal` of its own (an account's Balance tab): the pop-up it's in asks for it. */
export const useUnsaved = (values: unknown): void => useReport(useChanged(values));
