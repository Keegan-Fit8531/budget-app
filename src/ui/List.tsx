import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Chevron } from './components';
import { useKept } from './kept';

// ---------------------------------------------------------------------------------------------
// A list laid out like a bank statement (DESIGN.md → A list): one line a row, straight on the card, under headings
// that stay put while the rows scroll. Goes inside a `.list`.
// ---------------------------------------------------------------------------------------------

/**
 * Rows under one heading (a month, a day, what's pending), with what they come to on the right. The heading stays at
 * the top of the screen while they scroll by. With `onToggle` a tap on it folds them away; `days` puts its chevron in
 * the day margin, so the heading lines up with the names. `mark`: a ring of its parts, before the title.
 */
export function ListGroup({ mark, title, note, total, open = true, onToggle, days, children }: {
  mark?: ReactNode; title: ReactNode; note?: ReactNode; total?: ReactNode; open?: boolean; onToggle?: () => void; days?: boolean; children?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const was = useRef(open);
  // Folded part way down, with its heading stuck at the top: the heading stays where it was tapped, not off the screen.
  useLayoutEffect(() => {
    if (was.current && !open) ref.current?.scrollIntoView({ block: 'nearest' });
    was.current = open;
  }, [open]);
  const chevron = <Chevron size={16} />, sum = total && <span className="num muted">{total}</span>;
  return (
    <section ref={ref} className="list-group">
      {onToggle
        ? <button type="button" className="list-head" aria-expanded={open} onClick={onToggle}>{days && chevron}<Words name={title} note={note} end={!days && chevron} />{sum}</button>
        : <h3 className="list-head">{mark}<Words name={title} note={note} />{sum}</h3>}
      {open && children}
    </section>
  );
}

/** A name, then a few muted words beside it (under it when they don't fit), and a heading's chevron after them. */
export const Words = ({ name, note, clip, end }: { name: ReactNode; note?: ReactNode; clip?: boolean; end?: ReactNode }) => (
  <span className="line-name"><span className={clip ? 'clip' : undefined}>{name}</span>{note ? <span className="small muted">{note}{end}</span> : end}</span>
);

/** What's finished, at the end of a list: folded until its heading is tapped. */
export function ListRest({ title, total, children }: { title: string; total?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useKept(title, false);
  return <ListGroup title={title} total={total} open={open} onToggle={() => setOpen(!open)}>{children}</ListGroup>;
}

export interface Line {
  /** The day, in the left margin: blank when it's the same as the row above, left out in a list without days. */
  day?: string;
  /** A small mark before the name instead (an account's `Dot`). */
  mark?: ReactNode;
  name: ReactNode;
  /** A few muted words after the name: only what the other rows don't say. */
  note?: ReactNode;
  amount?: ReactNode;
  /** What's left in the account after it, in a column of its own. */
  after?: ReactNode;
  /** It doesn't count (money that only moved), or it's done. */
  muted?: boolean;
  /** What a tap opens (the row's form), the page it's set on (`#/debts`), or what it shows under the row. */
  onClick?: () => void;
  href?: string;
  more?: () => ReactNode;
  /** With `more`: its name in the list, so it's still open when you come back to the page. */
  id?: string;
}

/** One row: the day in the left margin, what it is, the amount on the right. */
export function ListLine({ day, mark, name, note, amount, after, muted, onClick, href, more, id = '' }: Line) {
  const [open, setOpen] = useKept(id && `row ${id}`, false);
  const cls = `line${muted ? ' muted' : ''}`;
  const row = (
    <>
      {day !== undefined && <span className="line-day">{day}</span>}
      {mark}
      <Words name={name} note={note} clip={!!more && !note} />
      {amount !== undefined && <span className="num line-amt">{amount}</span>}
      {after !== undefined && <span className="num muted line-after">{after}</span>}
    </>
  );
  if (href) return <a className={cls} href={href}>{row}</a>;
  if (!more) return onClick ? <button type="button" className={cls} onClick={onClick}>{row}</button> : <div className={cls}>{row}</div>;
  return (
    <>
      <button type="button" className={cls} aria-expanded={open} onClick={() => setOpen(!open)}>{row}</button>
      {open && <div className={`line-more small muted${day === undefined ? '' : ' in'}`}>{more()}</div>}
    </>
  );
}
