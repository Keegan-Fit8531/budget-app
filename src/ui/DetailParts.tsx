import { useState, type ReactNode } from 'react';

// ---------------------------------------------------------------------------------------------
// The pieces every card's Details is made of, so Accounts and Debts read the same way: one row for
// every list, and tabs that show one list at a time instead of seven stacked up.
// ---------------------------------------------------------------------------------------------

/**
 * One line of a list in Details: the date (and a note under it, "in 4 days"), what it was (and one note
 * under it), the amount on the right, then a mark or button. `muted` for what's done (paid), `pending`
 * for what isn't settled yet, `picked` for the day being looked at.
 */
export function DateRow({ date, dateNote, title, note, amount, mark, muted, pending, picked, label }: {
  date: ReactNode; dateNote?: ReactNode; title: ReactNode; note?: ReactNode; amount?: ReactNode; mark?: ReactNode;
  muted?: boolean; pending?: boolean; picked?: boolean; label?: string;
}) {
  return (
    <div className={`list-row small date-row${muted ? ' muted' : ''}${pending ? ' pending' : ''}${picked ? ' picked' : ''}`} aria-label={label}>
      <span className="row-date">
        <span className="block">{date}</span>
        {dateNote && <span className="xs muted block">{dateNote}</span>}
      </span>
      <span className="grow min0">
        <span className="block">{title}</span>
        {note && <span className="xs muted block">{note}</span>}
      </span>
      {amount !== undefined && <span className="num row-amt">{amount}</span>}
      {mark && <span className="row-mark">{mark}</span>}
    </div>
  );
}

export interface DetailTab { id: string; label: string; content: ReactNode }

/**
 * A card's lists under Details, one at a time: a tab for each that has something in it (`content` null or
 * false leaves it out). One tab shows its list with no tabs above it.
 */
export function DetailTabs({ name, tabs }: { name: string; tabs: (DetailTab | null | false | undefined)[] }) {
  const shown = tabs.filter((t): t is DetailTab => !!t && !!t.content);
  const [pick, setPick] = useState<string | null>(null);
  const tab = shown.find((t) => t.id === pick) ?? shown[0];
  if (!tab) return null;
  return (
    <div className="detail-tabs stack gap-12">
      {shown.length > 1 && (
        <div className="seg fill" role="tablist" aria-label={`${name}: more`}>
          {shown.map((t) => <button key={t.id} role="tab" aria-selected={tab.id === t.id} onClick={() => setPick(t.id)}>{t.label}</button>)}
        </div>
      )}
      <div role={shown.length > 1 ? 'tabpanel' : undefined} className="stack gap-12">{tab.content}</div>
    </div>
  );
}
