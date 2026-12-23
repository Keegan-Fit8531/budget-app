import type { ReactNode } from 'react';
import { Icon } from './Icon';

// ---------------------------------------------------------------------------------------------
// The parts every card (an account, a debt, a goal) is built from, so all cards read alike:
//   CardHead  →  the figure (.acct-fig)  →  Tiles  →  one line per item  →  DetailsToggle + Details.
// `testing/structure.test.ts` fails on a card head or a row of tiles built by hand.
// ---------------------------------------------------------------------------------------------

/**
 * A card's top row: its colour mark (`AccIcon`), its name and one line under it, then what sits on the
 * right, in this order: the sync pill, then one edit button (only the move buttons while reordering).
 */
export function CardHead({ icon, title, sub, side }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; side?: ReactNode }) {
  return (
    <div className="acct-head">
      {icon}
      <div className="grow min0">
        <h2 className="h2 clip">{title}</h2>
        {sub && <p className="small muted clip">{sub}</p>}
      </div>
      {side && <div className="acct-side">{side}</div>}
    </div>
  );
}

/** A card's one edit button (the pencil): it opens the card's pop-up with a tab for each thing to change. `label` says what's in it. */
export function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button className="icon-btn mini has-tip tip-left" data-tip="Edit" aria-label={label} onClick={onClick}><Icon name="edit" size={14} /></button>;
}

/** A row of figure tiles under a card's figure: two to four `Tile`s, evenly wide. */
export function Tiles({ children }: { children: ReactNode }) {
  return <div className="trio">{children}</div>;
}

/**
 * One figure tile: what it is, the figure, and one note. About 100px wide on a phone, so the note stays
 * under ~15 characters ("next 23 Nov"); the sentence goes behind Details. `valueClass`/`noteClass`:
 * `neg` or `pos` only, for "short" and "fine".
 */
export function Tile({ label, value, note, valueClass, noteClass, clip }: {
  label: ReactNode; value: ReactNode; note?: ReactNode; valueClass?: string; noteClass?: string; clip?: boolean;
}) {
  return (
    <div className="stat">
      <span className={`small muted${clip ? ' clip' : ''}`}>{label}</span>
      <b className={valueClass || undefined}>{value}</b>
      {note !== undefined && note !== null && note !== '' && <span className={`xs ${noteClass || 'muted'}`}>{note}</span>}
    </div>
  );
}
