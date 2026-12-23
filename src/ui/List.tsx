import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Chevron } from './components';

// ---------------------------------------------------------------------------------------------
// A list laid out like a bank statement (DESIGN.md → A list): one line a row, straight on the card, under headings
// that stay put while the rows scroll. Goes inside a `.list`.
// ---------------------------------------------------------------------------------------------

/**
 * Rows under one heading (a month, what's pending), with what they come to on the right. The heading stays at the top
 * of the screen while they scroll by. With `onToggle` a tap on it folds them away.
 */
export function ListGroup({ title, total, open = true, onToggle, children }: {
  title: string; total?: ReactNode; open?: boolean; onToggle?: () => void; children?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const was = useRef(open);
  // Folded part way down, with its heading stuck at the top: the heading stays where it was tapped, not off the screen.
  useLayoutEffect(() => {
    if (was.current && !open) ref.current?.scrollIntoView({ block: 'nearest' });
    was.current = open;
  }, [open]);
  const words = <><span className="grow">{title}</span>{total && <span className="num muted">{total}</span>}</>;
  return (
    <section ref={ref} className="list-group">
      {onToggle
        ? <button type="button" className="list-head" aria-expanded={open} onClick={onToggle}><Chevron size={16} />{words}</button>
        : <h3 className="list-head">{words}</h3>}
      {open && children}
    </section>
  );
}

/**
 * One row: the day in the left margin (blank when it's the same as the row above), what it is, the amount on the right.
 * `muted` for what doesn't count (money that only moved). A tap shows `more` under it.
 */
export function ListLine({ day, name, amount, muted, more }: { day?: string; name: string; amount: string; muted?: boolean; more: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" className={`line${muted ? ' muted' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
      {day !== undefined && <span className="line-day">{day}</span>}
      <span className="grow min0">
        <span className="clip block">{name}</span>
        {open && <span className="small muted block">{more()}</span>}
      </span>
      <span className="num line-amt">{amount}</span>
    </button>
  );
}
