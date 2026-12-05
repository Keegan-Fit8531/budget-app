import { addMonths, diffDays, gemCycleEndOnOrAfter, type ISODate } from '../../../../core/dates';
import type { Debt } from '../../../../core/types';
import { refitPlans, syncCardPlans } from './cardPlans';

// ---------------------------------------------------------------------------------------------
// A one-time repair of a Gem card's saved plans (`state/upgrade.ts` runs it once, by flag):
//   - plan end dates were worked out a statement month short (Gem: moved on 17 Nov, ends 20 May, not 20 Apr);
//   - a special deal set up while pending, then answered again in Plan check when it posted under another
//     date and name, was a plan twice, and the second one took the money of the plans the balance had left.
// ---------------------------------------------------------------------------------------------

/** The end date the short count gave, from `from` with `months` to go. */
const shortEnds = (from: ISODate, months: number) => addMonths(gemCycleEndOnOrAfter(from), Math.max(1, Math.round(months)) - 1);

export function repairGemPlans(debt: Debt, today: ISODate): void {
  if (debt.rules !== 'gem') return;
  // End dates the short count made (from the purchase, or from a screenshot's "N months remaining" on the day it was read).
  for (const p of debt.plans) {
    if (!p.ends || !p.months) continue;
    const ours = p.id.startsWith('card-') || p.ends === shortEnds(p.purchaseDate, p.months) || (!!p.seen && p.ends === shortEnds(p.seen.asOf, p.months));
    if (ours) p.ends = addMonths(p.ends, 1);
  }
  const made = (debt.cardPlans ?? []).filter((k) => !k.includes('|')).map((k) => addMonths(k, 1));
  // A Plan check answer that made a second plan for a purchase already here.
  let twins = false;
  for (const p of debt.plans.filter((x) => x.id.startsWith('ask-'))) {
    const twin = debt.plans.find((x) => x !== p && !x.id.startsWith('ask-') && x.original === p.original && x.months === p.months && Math.abs(diffDays(x.purchaseDate, p.purchaseDate)) <= 31);
    if (!twin) continue;
    const key = `${p.purchaseDate}|${p.original}`;
    if (debt.planAnswers?.[key] && !debt.planAnswers[key].was) delete debt.planAnswers[key];
    debt.plans = debt.plans.filter((x) => x !== p);
    twins = true;
  }
  // The twin took what the month plans had left, so they were dropped as paid off: let them be made again.
  debt.cardPlans = twins ? made.filter((k) => k <= today) : made;
  syncCardPlans(debt, today);
  refitPlans(debt, today);
}
