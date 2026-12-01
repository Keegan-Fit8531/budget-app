import { describe, expect, it } from 'vitest';
import type { Extraction } from '../types';
import { debtBudget, upload, debt } from '../../../testing/fixtures';

// Afterpay's Upcoming payments, read as one order per row (as Gemini often does), with orders saved
// earlier one row each: three $10.00 rows of one Shop A order used to all match one saved piece and
// block Confirm. Made-up shops and amounts.
const row = (merchant: string, date: string, amount: string, label: string) =>
  ({ merchant, instalments: [{ date, amount, label, paid: false }] });

const screen: Extraction = {
  kind: 'afterpay',
  afterpay: {
    listsAllDue: true,
    orders: [
      row('Shop A', '2026-12-10', '10.00', '1 of 4'), row('Gizmo Ltd', '2026-12-10', '5.00', '1 of 4'), row('Gizmo Ltd', '2026-12-10', '8.00', '1 of 4'),
      row('Shop A', '2026-12-24', '10.00', '2 of 4'), row('Gizmo Ltd', '2026-12-24', '8.00', '2 of 4'), row('Gizmo Ltd', '2026-12-24', '5.00', '2 of 4'),
      row('Shop A', '2027-01-07', '10.00', '3 of 4'), row('Gizmo Ltd', '2027-01-07', '5.00', '3 of 4'), row('Gizmo Ltd', '2027-01-07', '8.00', '3 of 4'),
      row('Shop A', '2027-01-21', '10.01', '4 of 4'), row('Gizmo Ltd', '2027-01-21', '4.99', '4 of 4'), row('Gizmo Ltd', '2027-01-21', '8.01', '4 of 4'),
    ],
  },
};

describe('Afterpay Upcoming payments, a row per payment', () => {
  it('joins the rows into whole orders, takes over pieces saved earlier, and never blocks', () => {
    const b = debtBudget();
    const ap = debt(b, 'afterpay');
    ap.plans = [
      { id: 'a3', name: 'Shop A', type: 'afterpay', original: 1000, remaining: 1000, asOf: '2026-11-27', purchaseDate: '2026-11-27', instalments: [{ date: '2027-01-07', amount: 1000 }] },
      { id: 'a4', name: 'Shop A', type: 'afterpay', original: 1001, remaining: 1001, asOf: '2026-11-27', purchaseDate: '2026-11-27', instalments: [{ date: '2027-01-21', amount: 1001 }] },
      { id: 'old', name: 'Gone Shop', type: 'afterpay', original: 900, remaining: 900, asOf: '2026-11-27', purchaseDate: '2026-11-01', instalments: [{ date: '2026-12-31', amount: 900 }] },
    ];
    const r = upload(b, screen, '2026-12-01');
    expect(r.issues.filter((i) => i.level === 'block')).toEqual([]);
    const plans = debt(b, 'afterpay').plans;
    // One Shop A order of four (kept on a saved piece), two Gizmo orders of four, Gone Shop paid off.
    expect(plans.map((p) => [p.name, p.instalments!.length, p.remaining]).sort()).toEqual([
      ['Gizmo Ltd', 4, 1999], ['Gizmo Ltd', 4, 3201], ['Shop A', 4, 4001],
    ]);
    expect(plans.find((p) => p.name === 'Shop A')!.id).toBe('a3');
    // Its total is the whole order, not the piece's $10.00, so its bar shows what's been paid.
    expect(plans.find((p) => p.name === 'Shop A')!.original).toBe(4001);
    // The joined piece isn't counted as a payment made.
    expect((debt(b, 'afterpay').paid ?? []).some((x) => x.planId === 'a4')).toBe(false);
  });

  it('a second order matching one already taken becomes a new order, with a note', () => {
    const b = debtBudget();
    debt(b, 'afterpay').plans = [{ id: 'g', name: 'Gizmo Ltd', type: 'afterpay', original: 2000, remaining: 2000, asOf: '2026-11-27', purchaseDate: '2026-11-27' }];
    const twice: Extraction = { kind: 'afterpay', afterpay: { listsAllDue: false, orders: [row('Gizmo Ltd', '2026-12-10', '5.00', '1 of 4'), row('Gizmo Ltd', '2026-12-10', '8.00', '1 of 4')] } };
    const r = upload(b, twice, '2026-12-01');
    expect(r.issues.filter((i) => i.level === 'block')).toEqual([]);
    expect(r.issues.map((i) => i.text).join(' ')).toMatch(/already Gizmo Ltd, so this one is added as a new order/);
    expect(debt(b, 'afterpay').plans).toHaveLength(2);
  });

  it('an order part-way through ("3 of 4") gets its whole cost, so the payments made show as paid', () => {
    const b = debtBudget();
    debt(b, 'afterpay').plans = [{ id: 'p3', name: 'Coat Co', type: 'afterpay', original: 4000, remaining: 4000, asOf: '2026-11-27', purchaseDate: '2026-11-27', instalments: [{ date: '2026-12-31', amount: 4000 }] }];
    const two: Extraction = { kind: 'afterpay', afterpay: { listsAllDue: true, orders: [row('Coat Co', '2026-12-31', '40.00', '3 of 4'), row('Coat Co', '2027-01-14', '39.98', '4 of 4')] } };
    upload(b, two, '2026-12-01');
    const p = debt(b, 'afterpay').plans[0];
    expect([p.remaining, p.original]).toEqual([7998, 15998]);
  });
});
