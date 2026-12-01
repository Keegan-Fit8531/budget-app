import type { ReactNode } from 'react';
import { Icon } from '../../ui/Icon';
import { Ring } from '../../ui/Ring';
import { EditButton } from '../../ui/Card';

/**
 * The top of the Planner's card, on petrol (the colour kept for payday): what's left after the plan, a ring of
 * how much of the pay that is (in payday's ochre) and "Put it to work" (Optimise); then the pay, with the one edit
 * button (the Pay pop-up: the pay is what it edits, not what's left), and what's budgeted.
 * The figures are worked out by the page (`logic/plannerFigures.ts`); this only lays them out.
 */
export function PayBand({ label, main, cents, note, used, action, share, payLabel, pay, budgeted, onEdit }: {
  /** "Left after your plan", or the view's wording. */
  label: string;
  main: string;
  cents: string;
  /** A line under the figure: the pay isn't in yet, or it's short. */
  note?: ReactNode;
  /** "Leftover put to work … Edit · Undo", once it has been. */
  used?: ReactNode;
  /** Opens Optimise: "Put it to work", or "Change where it goes" once used. */
  action?: { label: string; onClick: () => void };
  /** % of the pay left (`leftShare`); no ring at 0. */
  share: number;
  /** "Expected pay" until a payslip is in, then "Pay received". */
  payLabel: string;
  pay: string;
  budgeted: string;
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
        {share > 0 && (
          <Ring value={share / 100} color="var(--accent)" track="var(--on-brand-fill)" label={`${share}% of the pay left`}>
            <b>{share}%</b><span>of pay</span>
          </Ring>
        )}
      </div>
      {/* With what's left, as it's what it acts on: under it on a phone, beside its ring on a laptop (pages.css). */}
      {action && (
        <button type="button" className="chip-on-brand pay-band-act" onClick={action.onClick}>
          {action.label}<Icon name="right" size={16} />
        </button>
      )}
      <div className="pay-band-figs">
        <div className="pay-band-fig">
          <span className="pay-band-label">
            {payLabel}<EditButton label="Pay: this pay's amount, payday and expected pay" onClick={onEdit} />
          </span>
          <b>{pay}</b>
        </div>
        <div className="pay-band-fig">
          <span className="pay-band-label">Budgeted</span>
          <b>{budgeted}</b>
        </div>
      </div>
    </div>
  );
}
