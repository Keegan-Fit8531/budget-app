import { describe, expect, it } from 'vitest';
import { answeredChecks, billChecks } from './billCheck';
import { billTracker } from '../../../engine/balances/billTracker';
import { billTxns, billsBudget as bills } from '../../../testing/fixtures';
import type { Budget } from '../../../core/types';

const { out, toWeekly } = billTxns;

/** Misc bills holding Gem Visa's statement-day payment, with $200 paid to Gem from Weekly allowance the day before (or `txns`). */
function gemHeld(txns: Parameters<typeof bills>[1] = { weekly: [out('2026-11-20', 20000, 'Gem Visa Smith J 000000123456')] }): Budget {
  const b = bills([], txns);
  b.accounts.push({ id: 'gem', name: 'Gem Visa', kind: 'external', color: '#000', groupId: 'debt' });
  b.split.push({ accountId: 'gem', amount: 0, mode: 'exact' });
  b.debts = [{
    id: 'gem', name: 'Gem Visa', kind: 'card', rules: 'gem', accountId: 'gem', holdAccountId: 'bills', statementDay: 21,
    plans: [{ id: 'p1', name: 'TV', type: 'interest-free', original: 100000, remaining: 50400, asOf: '2026-10-01', purchaseDate: '2026-10-01', months: 6 }],
    balance: { amount: 50400, asOf: '2026-11-18' },
  }];
  return b;
}

describe('bill check', () => {
  const skinny = (d: string) => out(d, 7900, 'Skinny Fixed Card number: 4111');

  it('a bill that keeps coming out two days later: suggest its real day', () => {
    // Set for the 17th; the bank shows the 19th (21 Sep: the 19th was a Saturday).
    const b = bills([{ name: 'Internet (Skinny)', amount: 7900, start: '2026-01-17' }],
      { weekly: [skinny('2026-09-21'), skinny('2026-10-19'), skinny('2026-11-19')], bills: [toWeekly('2026-09-20', 7900), toWeekly('2026-10-18', 7900), toWeekly('2026-11-18', 7900)] });
    const day = billChecks(b, '2026-11-22').find((c) => c.kind === 'day')!;
    expect(day.title).toBe('Internet (Skinny) comes out on the 19th');
    expect(day.detail).toContain('after payday on 18 Dec');
    // The store changes a copy (and the matching is cached per budget object).
    const changed = structuredClone(b);
    day.apply!.run(changed);
    expect(changed.items[0].start).toBe('2026-01-19');
    expect(billChecks(changed, '2026-11-22').some((c) => c.kind === 'day')).toBe(false);
  });

  it('a new bill set to start on a day the bank already showed it on another: move it', () => {
    // Set to start on 10 Dec, but it came out on the 20th, on the Weekly allowance card, in October and November.
    const canv = (d: string) => out(d, 1500, 'Paypal *Canv Card number: 4111');
    const b = bills([{ name: 'Canva', amount: 1500, start: '2026-12-10' }],
      { weekly: [canv('2026-10-20'), canv('2026-11-20')], bills: [toWeekly('2026-11-21', 1500)] });
    const day = billChecks(b, '2026-11-22').find((c) => c.kind === 'day')!;
    expect(day.title).toBe('Canva comes out on the 20th');
    expect(day.detail).toContain('next one would be 20 Dec, so the next pay covers it');
    const changed = structuredClone(b);
    day.apply!.run(changed);
    expect(changed.items[0].start).toBe('2026-12-20');
    expect(billChecks(changed, '2026-11-22').some((c) => c.kind === 'day')).toBe(false);
    // Already on its day (or not seen): nothing to ask.
    expect(billChecks(bills([{ name: 'Canva', amount: 1500, start: '2026-12-20' }], { weekly: [canv('2026-11-20')] }), '2026-11-22').some((c) => c.kind === 'day')).toBe(false);
  });

  it('a day in the next month: “Change to the 5th” is the 5th, however long the month before', () => {
    // Set for the 28th. 28 Nov + 7 days is the 5th, but the cost starts on 28 Jan, and that + 7 is the 4th.
    const net = (d: string) => out(d, 8300, 'Fibre Co');
    const b = bills([{ name: 'Fibre Co', amount: 8300, start: '2026-01-28' }], { bills: [net('2026-10-05'), net('2026-11-05'), net('2026-12-05')] }, 50000, '2026-12-22');
    const day = billChecks(b, '2026-12-22').find((c) => c.kind === 'day')!;
    expect(day.apply!.label).toBe('Change to the 5th');
    const changed = structuredClone(b);
    day.apply!.run(changed);
    expect(changed.items[0].start).toBe('2026-02-05');
    expect(billChecks(changed, '2026-12-22').filter((c) => c.kind === 'day')).toEqual([]); // not asked again
  });

  it('Undo on a change you said yes to puts the cost back, unless you’ve changed it since', () => {
    const paid = (d: string, cents: number) => out(d, cents, 'Fibre Co');
    const b = bills([{ name: 'Fibre Co', amount: 7600, start: '2026-01-17' }],
      { bills: [paid('2026-09-21', 7900), paid('2026-10-19', 7900), paid('2026-11-19', 7900)] });
    const asked = billChecks(b, '2026-11-22');
    expect(asked.map((c) => c.kind)).toEqual(['day', 'amount']);
    // As the pop-up answers: the change, then the answer kept.
    const yes = structuredClone(b);
    for (const c of asked) { c.apply!.run(yes); yes.billChecks = { ...yes.billChecks, [c.key]: '2026-11-22' }; }
    expect(yes.items[0]).toMatchObject({ start: '2026-01-19', amount: 7900 });
    const undoAll = (from: Budget) => { const d = structuredClone(from); for (const a of answeredChecks(d, '2026-11-22')) a.undo(d); return structuredClone(d); };
    expect(answeredChecks(yes, '2026-11-22').map((a) => a.title)).toEqual(['Fibre Co: which day it comes out', 'Fibre Co: its amount']);
    expect(undoAll(yes)).toEqual({ ...b, billChecks: {} });
    expect(billChecks(undoAll(yes), '2026-11-22').map((c) => c.key)).toEqual(asked.map((c) => c.key));
    // Its amount changed by hand since: that stays; the day goes back.
    const edited = structuredClone(yes);
    edited.items[0].amount = 8500;
    expect(undoAll(edited).items[0]).toMatchObject({ start: '2026-01-17', amount: 8500 });
  });

  it('a bill whose amount changed: suggest the new amount, and not again once you say no', () => {
    const b = bills([{ name: 'Mobile', amount: 19412, start: '2026-01-05' }],
      { bills: [out('2026-10-05', 19873, 'Spark Pay Mo'), out('2026-11-05', 19873, 'Spark Pay Mo')] });
    const amount = billChecks(b, '2026-11-22').find((c) => c.kind === 'amount')!;
    expect(amount.title).toBe('Mobile is now $198.73');
    b.billChecks = { [amount.key]: '2026-11-22' };
    expect(billChecks(b, '2026-11-22').some((c) => c.kind === 'amount')).toBe(false);
  });

  it('a bill that keeps coming out at three times its plan: ask if it’s shared (set up in its editor) or has gone up', () => {
    // Planned at a $15 share of a $45 streaming bill, charged on the Weekly allowance card and made up from Misc bills.
    const stream = (d: string) => out(d, 4500, 'Streamo Card number: 4111');
    const b = bills([{ name: 'Streamo', amount: 1500, start: '2026-01-10' }],
      { weekly: [stream('2026-10-10'), stream('2026-11-10')], bills: [toWeekly('2026-10-10', 4500), toWeekly('2026-11-10', 4500)] });
    const asked = billChecks(b, '2026-11-22');
    expect(asked.map((c) => c.title)).toEqual(['Is Streamo shared?']);
    expect(asked[0].edit).toEqual({ label: 'Yes, it’s shared', main: true, shared: { amount: 4500, times: 3 } });
    // Set up as shared in its editor (the whole $45; two others pay back $15 each): nothing more to ask.
    const shared = structuredClone(b);
    Object.assign(shared.items[0], { amount: 4500, paidBack: [{ who: 'Ana', amount: 1500 }, { who: 'Ben', amount: 1500 }] });
    expect(billChecks(shared, '2026-11-22')).toEqual([]);
    // Or it's gone up: the new amount, not asked again (and Undo can ask it again).
    const upped = structuredClone(b);
    asked[0].apply!.run(upped);
    upped.billChecks = { [asked[0].key]: '2026-11-22' };
    expect(upped.items[0].amount).toBe(4500);
    expect(billChecks(upped, '2026-11-22')).toEqual([]);
    expect(answeredChecks(upped, '2026-11-22').map((a) => a.title)).toEqual(["Streamo: whether it's shared"]);
  });

  it('several dates paid at once (two kindy weeks in one payment) isn’t asked about: per week, that’s the plan', () => {
    const kindy = (d: string) => out(d, 6000, 'Kindergarten Fees');
    const b = bills([{ name: 'Kindergarten', amount: 3000, frequency: 'weekly', start: '2026-01-05' }],
      { bills: [kindy('2026-10-12'), kindy('2026-10-26'), kindy('2026-11-09')] });
    expect(billChecks(b, '2026-11-22').filter((c) => c.title.includes('shared'))).toEqual([]);
  });

  it("a bill not seen 3 days after it was due: ask if it's been paid", () => {
    const b = bills([{ name: 'Canva', amount: 2000, start: '2026-01-19' }], {});
    const late = billChecks(b, '2026-11-22');
    expect(late.map((c) => c.kind)).toEqual(['late']);
    expect(late[0].key).toBe('paid|i0|2026-11-19');
    // It may be set on the wrong day, not unpaid: its editor opens with the date warning.
    expect(late[0].edit).toEqual({ label: 'Change its date', checkDate: true });
  });

  it('a bill on another card not made up yet: ask to move the money', () => {
    const b = bills([{ name: 'Netflix', amount: 1800, start: '2026-01-20' }], { weekly: [out('2026-11-21', 5397, 'Netflix New Card number: 4111')] });
    expect(billChecks(b, '2026-11-22').map((c) => c.title)).toEqual(['Move $18 to Weekly allowance']);
  });

  it('a held debt payment the bank shows paid from another account: ask if that was it', () => {
    const b = gemHeld();
    const gem = () => billTracker(b, 'bills', '2026-11-22').rows.filter((r) => r.debtId === 'gem');
    expect(gem().length).toBeGreaterThan(0);
    expect(gem().every((r) => r.status === 'paid')).toBe(true);
    const held = billChecks(b, '2026-11-22').find((c) => c.kind === 'held')!;
    expect(held.title).toMatch(/^Was Gem Visa's \$[\d.,]+ paid from Weekly allowance\?$/);
    expect(held.asks!.map((a) => a.label)).toEqual(['No, Misc bills paid it', 'No, Misc bills will pay it']);
    expect(held.key).toBe('held|gem|2026-11-21');

    // "Yes, that paid it": its money is still in Misc bills, so suggest moving it back.
    const yes = structuredClone(b);
    yes.billChecks = { [held.key]: '2026-11-22' };
    expect(billChecks(yes, '2026-11-22').map((c) => c.kind)).toEqual(['move']);
    expect(billTracker(yes, 'bills', '2026-11-22').toMove.length).toBe(gem().length);

    // "No, Misc bills will pay it": it's to come again, and isn't asked again.
    const still = structuredClone(b);
    held.asks![1].run(still, held.asks![1].initial);
    still.billChecks![held.key] = '2026-11-22';
    const rows = billTracker(still, 'bills', '2026-11-22').rows.filter((r) => r.debtId === 'gem');
    expect(rows.every((r) => r.status === 'due' && r.late)).toBe(true);
    expect(billChecks(still, '2026-11-22')).toEqual([]);
  });

  it('an extra payment: the held one is still to come, or paid by Misc bills once the bank shows it', () => {
    const b = gemHeld();
    const held = billChecks(b, '2026-11-22').find((c) => c.kind === 'held')!;
    expect(held.also!.label).toBe('No, it was an extra payment');
    const extra = (x: Budget) => {
      const d = structuredClone(x);
      held.also!.run(d);
      d.billChecks![held.key] = '2026-11-22';
      return structuredClone(d);
    };
    const gem = (x: Budget) => billTracker(x, 'bills', '2026-11-22').rows.filter((r) => r.debtId === 'gem');
    const d = extra(b);
    expect(gem(d).map((r) => [r.amount, r.status])).toEqual(gem(b).map((r) => [r.amount, 'due']));
    expect(billChecks(d, '2026-11-22')).toEqual([]); // nothing to move back to Weekly allowance either

    // Misc bills paid it as well, with a little more: Weekly allowance's payment fits its amount better, until you say it was extra.
    const total = gem(b).reduce((t, r) => t + r.amount, 0);
    const both = gemHeld({ weekly: [out('2026-11-20', total - 500, 'Gem Visa Smith J 000000123456')], bills: [out('2026-11-22', total * 2, 'Gem Visa Smith J 000000123456')] });
    expect(gem(both).every((r) => r.match?.how === 'card')).toBe(true);
    expect(gem(extra(both)).every((r) => r.status === 'paid' && r.match?.how === 'direct')).toBe(true);
    expect(billChecks(extra(both), '2026-11-22')).toEqual([]);

    // Listed under Your answers; Undo asks again.
    const [answer] = answeredChecks(d, '2026-11-22');
    expect(answer.title).toBe('Gem Visa 21 Nov: an extra payment from another account');
    const undone = structuredClone(d);
    answer.undo(undone);
    expect(undone.billChecks).toEqual({});
    expect(billChecks(structuredClone(undone), '2026-11-22').map((c) => c.kind)).toEqual(['held']);
  });

  it('still to send, for a different amount, and undone', () => {
    const b = gemHeld();
    const held = billChecks(b, '2026-11-22').find((c) => c.kind === 'held')!;
    let d = structuredClone(b);
    held.asks![1].run(d, 15000);
    d.billChecks![held.key] = '2026-11-22';
    d = structuredClone(d);
    const rows = billTracker(d, 'bills', '2026-11-22').rows.filter((r) => r.debtId === 'gem');
    expect(rows.map((r) => [r.amount, r.status])).toEqual([[15000, 'due']]);
    const answers = answeredChecks(d, '2026-11-22');
    expect(answers.map((a) => a.title)).toEqual(['Gem Visa 21 Nov: still to send from Misc bills ($150)']);

    // Undo: back as it was, and the question is asked again.
    answers[0].undo(d);
    d = structuredClone(d);
    expect(d.debts![0].heldPay).toBeUndefined();
    expect(billChecks(d, '2026-11-22').map((c) => c.kind)).toEqual(['held']);
    expect(answeredChecks(d, '2026-11-22')).toEqual([]);
  });

  it("already paid from Misc bills (the bank doesn't show it yet): counted as paid, for that amount", () => {
    const b = gemHeld();
    const held = billChecks(b, '2026-11-22').find((c) => c.kind === 'held')!;
    let d = structuredClone(b);
    held.asks![0].run(d, 6000);
    d.billChecks![held.key] = '2026-11-22';
    d = structuredClone(d);
    const rows = billTracker(d, 'bills', '2026-11-22').rows.filter((r) => r.debtId === 'gem');
    expect(rows.map((r) => [r.amount, r.status])).toEqual([[6000, 'paid']]);
    expect(billChecks(d, '2026-11-22')).toEqual([]);
    expect(answeredChecks(d, '2026-11-22').map((a) => a.title)).toEqual(['Gem Visa 21 Nov: paid from Misc bills ($60)']);
  });

  it('Misc bills paid part of it: only that is paid, and it asks about the rest', () => {
    const b = gemHeld({ bills: [out('2026-11-22', 3000, 'Gem Visa Smith J 000000123456')] });
    const kept = billTracker(b, 'bills', '2026-11-20').rows.filter((r) => r.debtId === 'gem').reduce((t, r) => t + r.amount, 0);
    expect(kept).toBeGreaterThan(3000 * 1.2);
    const gem = (x: Budget) => billTracker(x, 'bills', '2026-11-22').rows.filter((r) => r.debtId === 'gem').map((r) => [r.amount, r.status]);
    expect(gem(b)).toEqual([[3000, 'paid'], [kept - 3000, 'due']]);
    const rest = billChecks(b, '2026-11-22').find((c) => c.key === 'rest|gem|2026-11-21')!;
    expect(rest.title).toBe("Is the rest of Gem Visa's payment still to send?");

    // "No, $30 was all": that's the whole payment.
    let all = structuredClone(b);
    rest.apply!.run(all);
    all.billChecks = { [rest.key]: '2026-11-22' };
    all = structuredClone(all);
    expect(gem(all)).toEqual([[3000, 'paid']]);
    expect(billChecks(all, '2026-11-22')).toEqual([]);

    // "Yes, more to send": $20 more, still to come.
    let more = structuredClone(b);
    rest.asks![0].run(more, 2000);
    more.billChecks = { [rest.key]: '2026-11-22' };
    more = structuredClone(more);
    expect(gem(more)).toEqual([[3000, 'paid'], [2000, 'due']]);
    expect(billChecks(more, '2026-11-22')).toEqual([]);
    // Undo: asked again, as it was.
    answeredChecks(more, '2026-11-22')[0].undo(more);
    more = structuredClone(more);
    expect(gem(more)).toEqual(gem(b));
  });

  it('no suggestions for accounts the bank connection does not fill', () => {
    const b = bills([{ name: 'Canva', amount: 2000, start: '2026-01-20' }], {});
    b.bankLinks = {};
    expect(billChecks(b, '2026-11-22')).toEqual([]);
    expect(billTracker(b, 'bills', '2026-11-22').rows.find((r) => r.name === 'Canva')!.status).toBe('paid');
  });
});
