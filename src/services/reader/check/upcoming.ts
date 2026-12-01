import type { Debt, DebtPlan } from '../../../core/types';
import type { ISODate } from '../../../core/dates';
import type { DraftOrder } from './draft';
import { sameName, toCents } from './figures';

// ---------------------------------------------------------------------------------------------
// Afterpay's "Upcoming payments" lists every payment due as a row of its own (AS Colour 1 of 4, 2 of 4 …),
// and Gemini may hand each row back as an order. Taken one row at a time, three $11.18 rows all match
// the same saved order and the rundown is blocked. So rows are joined back into whole orders first, and
// a whole order takes over pieces of it saved earlier as orders of their own.
// ---------------------------------------------------------------------------------------------

type Row = { order: DraftOrder; inst: DraftOrder['instalments'][number]; cents: number; k?: number; n?: number };

/** "3 of 4" → 3 and 4. */
function payNo(label?: string): { k?: number; n?: number } {
  const m = /(\d+)\s*of\s*(\d+)/i.exec(label ?? '');
  return m ? { k: Number(m[1]), n: Number(m[2]) } : {};
}

/**
 * The rows of an Upcoming payments screen joined into whole orders: the same shop, about the same amount
 * (Afterpay's last instalment can be a cent or two off), each payment after the one before ("2 of 4" after
 * "1 of 4"). Two orders from one shop at the same price stay apart because each date can hold one row of each.
 */
export function joinUpcoming(orders: DraftOrder[], makeId: () => string): DraftOrder[] {
  const rows: Row[] = orders.flatMap((order) => order.instalments.map((inst) => ({ order, inst, cents: toCents(inst.amount)?.cents ?? NaN, ...payNo(inst.label) })));
  // A row that couldn't be read is left in its own order, for the check to point at.
  if (rows.some((r) => Number.isNaN(r.cents) || !r.inst.date)) return orders;
  rows.sort((x, y) => x.inst.date.localeCompare(y.inst.date) || (x.k ?? 0) - (y.k ?? 0) || x.cents - y.cents);
  const chains: Row[][] = [];
  for (const r of rows) {
    const fits = chains.filter((c) => {
      const last = c[c.length - 1];
      return sameName(c[0].order.merchant, r.order.merchant) && last.inst.date < r.inst.date && Math.abs(c[0].cents - r.cents) <= 2
        && (r.k === undefined || last.k === undefined || (r.k === last.k + 1 && r.n === last.n));
    });
    const best = fits.sort((a, b) => Math.abs(a[0].cents - r.cents) - Math.abs(b[0].cents - r.cents))[0];
    if (best) best.push(r); else chains.push([r]);
  }
  return chains.map((c) => {
    const from = [...new Set(c.map((r) => r.order))];
    const one = from.length === 1 ? from[0] : undefined;
    const ids = new Set(from.map((o) => o.planId));
    return {
      planId: ids.size === 1 ? from[0].planId : '',
      merchant: c[0].order.merchant,
      purchaseDate: from.find((o) => o.purchaseDate)?.purchaseDate ?? '',
      // A total only when the whole order came as one (rows on their own print just the amount due).
      total: one ? one.total : { value: '' },
      newId: one?.newId ?? makeId(),
      instalments: c.map((r) => r.inst),
    };
  });
}

/**
 * Orders saved earlier that are pieces of this one: the same shop, with every instalment on one of this
 * order's dates (an earlier upload that saved each row as its own order). None already matched (`used`).
 */
export function orderPieces(merchant: string, dates: ISODate[], debt: Debt, used: Set<string>): DebtPlan[] {
  if (!merchant || !dates.length) return [];
  return debt.plans.filter((p) => !used.has(p.id) && sameName(p.name, merchant)
    && (p.instalments ?? []).length > 0 && p.instalments!.every((i) => dates.includes(i.date)));
}
