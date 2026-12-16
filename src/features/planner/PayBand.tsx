import type { ReactNode } from 'react';
import { Ring } from '../../ui/Ring';
import { EditButton } from '../../ui/Card';

/** The band's ring (in payday's ochre): its share filled (0 to 1), what it says inside, and what it says to a screen reader. */
export interface BandRing { value: number; big: string; small: string; label: string }

/**
 * The top of the Planner's card, on petrol (the colour kept for payday): the big figure (what's left after the plan,
 * or for the pay you're in what's spare now), a ring (how much of the pay is left, or of its days); then the pay,
 * with the one edit button (the Pay pop-up, which also holds Put it to work), and a second figure (what's budgeted,
 * or the next payday).
 * The figures are worked out by the page (`logic/plannerFigures.ts`, `logic/soFar.ts`); this only lays them out.
 */
export function PayBand({ label, main, cents, note, used, ring, payLabel, pay, second, onEdit }: {
  /** "Left after your plan", or the view's wording. */
  label: string;
  main: string;
  cents: string;
  /** A line under the figure: the pay isn't in yet, or it's short. */
  note?: ReactNode;
  /** "Leftover put to work … Edit · Undo", once it has been. */
  used?: ReactNode;
  /** No ring when it's left out. */
  ring?: BandRing;
  /** "Expected pay" until a payslip is in, then "Pay received". */
  payLabel: string;
  pay: string;
  /** The figure beside the pay: Budgeted, or Next payday. */
  second: { label: string; value: string };
  /** The one edit button, by the pay's label: opens the Pay pop-up. */
  onEdit: () => void;
}) {
  return (
    <div className="pay-band">
      <div className="pay-band-top">
        <div className="min0 stack gap-4">
          <p className="pay-band-label">{label}</p>
          <p className="big">{main}<small>{cents}</small></p>
          {note}
          {used}
        </div>
        {ring && (
          <Ring value={ring.value} color="var(--accent)" track="var(--on-brand-fill)" label={ring.label}>
            <b>{ring.big}</b><span>{ring.small}</span>
          </Ring>
        )}
      </div>
      <div className="pay-band-figs">
        <div className="pay-band-fig">
          <span className="pay-band-label">
            {payLabel}<EditButton label="This pay: put what's left to work, the pay, payday and expected pay" onClick={onEdit} />
          </span>
          <b>{pay}</b>
        </div>
        <div className="pay-band-fig">
          <span className="pay-band-label">{second.label}</span>
          <b>{second.value}</b>
        </div>
      </div>
    </div>
  );
}
