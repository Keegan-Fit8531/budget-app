import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billTracker } from './balances/billTracker';
import { balanceOn } from './balances/estimate';
import { bills, exactNeed } from './balances/outflows';
import { depositFor } from './balances/deposits';
import { paidBackDues, sentKey, yourShare } from './paidBack';
import { dueShare, planFor } from './plan';
import { periodContaining, shiftPeriod } from './periods';
import { repairBudget } from '../core/repair';
import { billTxns, billsBudget } from '../testing/fixtures';
import type { Txn } from '../core/types';

// A shared phone bill: $200 on the 5th, paid in full from Misc bills. Ana pays back $40 and Ben $30 for
// their plans: their money lands in Weekly allowance on the 1st, and is moved on to Misc bills. All made up.
const TODAY = '2026-12-03';
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`)); });
afterEach(() => vi.useRealTimers());

const inFrom = (date: string, amount: number, description: string): Txn => ({ date, amount, description });

/** Both paid Weekly allowance on 1 Dec; Ana's $40 was moved on to Misc bills, Ben's wasn't (unless `bothMoved`). */
function phone(balance: number, bothMoved = false) {
  const weekly = [inFrom('2026-12-01', 4000, 'A Smith Phone'), inFrom('2026-12-01', 3000, 'B Jones Phone')];
  const moved = [billTxns.fromWeekly('2026-12-01', 4000), ...(bothMoved ? [billTxns.fromWeekly('2026-12-01', 3000)] : [])];
  const b = billsBudget([{ name: 'Telco', amount: 20000, start: '2026-01-05', paidBack: [{ who: 'Ana', amount: 4000 }, { who: 'Ben', amount: 3000 }] }],
    { weekly, bills: moved }, balance, TODAY);
  b.split = b.split.map((l) => (l.accountId === 'bills' ? { ...l, mode: 'exact' } : l));
  return b;
}

describe('a shared bill paid in full, with others paying back their part', () => {
  it('payday sends only your share, this pay and the next', () => {
    const b = phone(17000);
    const p = periodContaining(TODAY, b.settings);
    expect(yourShare(b.items[0])).toBe(13000);
    expect(exactNeed(b, 'bills', p)).toBe(13000);
    expect(exactNeed(b, 'bills', shiftPeriod(p, 1, b.settings))).toBe(13000);
    expect(planFor(b, p).accounts.find((a) => a.account.id === 'bills')!.need).toBe(13000);
  });

  it('their money in before the bill’s pay starts: the plan still counts your share, not the whole bill', () => {
    // The bill on the 20th: their 1 Dec money is for 20 Dec's bill, in the 18 Dec pay. It's in Misc bills ($70) by
    // then, so payday sends $130, and the plan's costs say $130 too, not $200 with their $70 "already there".
    const b = phone(7000, true);
    b.items[0].start = '2026-01-20';
    b.accountTransactions!.bills.push(billTxns.out('2026-11-20', 20000, 'Telco Direct Debit'));
    const dec = periodContaining('2026-12-20', b.settings);
    const pays = [dec, shiftPeriod(dec, 1, b.settings)].map((p) => planFor(b, p).accounts.find((a) => a.account.id === 'bills')!);
    expect(pays.map((a) => [a.funded, a.need])).toEqual([[13000, 13000], [13000, 13000]]);
    expect(pays[0].dues.map((d) => [d.item.name, d.item.amount, d.back, dueShare(d)])).toEqual([['Telco', 20000, 7000, 13000]]);
  });

  it('their money is never spare: moved in, it pays the bill; not moved yet, it’s waiting', () => {
    // $130 your share + Ana's $40 moved in = $170. Ben's $30 is still in Weekly allowance.
    const t = billTracker(phone(17000), 'bills', TODAY);
    expect(t.rows.map((r) => [r.name, r.amount])).toEqual([['Telco', 20000]]);
    expect(t.paidBack.map((d) => [d.who, d.seen?.where, d.seen?.accountId])).toEqual([['Ana', 'here', 'bills'], ['Ben', 'elsewhere', 'weekly']]);
    expect(t.waiting).toBe(3000);
    expect(t.spare).toBe(0);
    expect(t.rows[0].covered).toBe(true);
    // Ana's $40 moved in isn't "money you moved yourself".
    expect(t.moves).toEqual([]);
  });

  it('both moved in: nothing waiting, and the balance after the bill is $0, not their $70', () => {
    const b = phone(20000, true);
    expect(billTracker(b, 'bills', TODAY).waiting).toBe(0);
    expect(billTracker(b, 'bills', TODAY).spare).toBe(0);
    expect(balanceOn(b, 'bills', '2026-12-10', TODAY)).toBe(0);
  });

  it('not seen anywhere: waiting, and still counted as coming in', () => {
    const b = phone(13000);
    b.accountTransactions = { bills: [], weekly: [] };
    const t = billTracker(b, 'bills', TODAY);
    expect(t.paidBack.every((d) => !d.seen)).toBe(true);
    expect(t.spare).toBe(0);
    expect(balanceOn(b, 'bills', '2026-12-10', TODAY)).toBe(0);
  });

  it('their money in early for the next pay’s bill is listed with it (`ahead`); payday sends the rest', () => {
    // The bill on the 20th, first on 20 Dec (the 18 Dec pay). Ana's $40 came 1 Dec and is here with $60 of yours;
    // Ben's $30 is still in Weekly allowance. The 18 Dec payday sends $200 − $100 here − Ben's $30 to come = $70.
    const on20th = (moved = true) => {
      const b = phone(10000);
      b.items[0].start = '2026-12-20';
      if (!moved) b.accountTransactions!.bills = [];
      return b;
    };
    const b = on20th();
    const t = billTracker(b, 'bills', TODAY);
    expect(t.paidBack).toEqual([]);
    expect(t.ahead.map((d) => [d.date, d.who, d.seen?.where])).toEqual([['2026-12-20', 'Ana', 'here'], ['2026-12-20', 'Ben', 'elsewhere']]);
    expect(t.spare).toBe(10000);
    expect(depositFor(b, 'bills', t.next.period, TODAY)).toBe(7000);
    // Nobody's money here: nothing ahead. Three weeks or more before the bill: not looked for yet.
    expect(billTracker(on20th(false), 'bills', TODAY).ahead).toEqual([]);
    expect(billTracker(on20th(), 'bills', '2026-11-25').ahead).toEqual([]);
  });

  it('a bank line counts for one bill only, and bills far ahead aren’t looked for', () => {
    const b = phone(17000);
    const dues = paidBackDues(b, 'bills', '2026-11-01', '2027-03-31', TODAY);
    expect(dues.filter((d) => d.who === 'Ana' && d.seen).map((d) => d.date)).toEqual(['2026-12-05']);
    expect(bills(b, 'bills', '2026-12-01', '2026-12-31').map((o) => o.amount)).toEqual([20000]);
  });

  it('a damaged list of who pays back is tidied, not shown as $NaN', () => {
    const b = phone(17000);
    b.items[0].paidBack = [{ who: 'Ana', amount: 4000 }, { who: 'Ben', amount: 'x' as unknown as number }];
    repairBudget(b);
    expect(b.items[0].paidBack).toEqual([{ who: 'Ana', amount: 4000 }]);
  });
});

describe('their money on its way: paid into Weekly allowance, then moved on to Misc bills', () => {
  // A $105 streaming plan on the 23rd, $35 each from Ana and Ben: the same amount, and "Ana" isn't on "A Smith Streamo", so which
  // payment is whose is a guess. A test that needs to know names them as the bank shows them ("A Smith (Ana)").
  const stream = (weekly: Txn[], bills: Txn[], today: string) => billsBudget(
    [{ name: 'Streamo', amount: 10500, start: '2026-01-23', paidBack: [{ who: 'Ana', amount: 3500 }, { who: 'Ben', amount: 3500 }] }],
    { weekly, bills }, 0, today);
  const where = (b: ReturnType<typeof stream>, from: string, to: string, today: string) =>
    paidBackDues(b, 'bills', from, to, today).map((d) => (d.seen ? `${d.seen.where} ${d.seen.txn.date}` : 'not seen')).sort();

  it('a week after the bill is still in time: people pay back once they see the charge', () => {
    const b = stream([inFrom('2026-11-28', 3500, 'A Smith Streamo'), inFrom('2026-11-30', 3500, 'B Jones Streamo')],
      [billTxns.fromWeekly('2026-11-28', 3500), billTxns.fromWeekly('2026-11-30', 3500)], '2026-12-14');
    expect(where(b, '2026-11-19', '2026-12-17', '2026-12-14')).toEqual(['here 2026-11-28', 'here 2026-11-30']);
  });

  it('one payment moved across counts once: the other part is still to come, not "in Weekly allowance"', () => {
    const b = stream([inFrom('2026-11-28', 3500, 'A Smith Streamo')], [billTxns.fromWeekly('2026-11-28', 3500)], '2026-11-29');
    expect(where(b, '2026-11-19', '2026-12-17', '2026-11-29')).toEqual(['here 2026-11-28', 'not seen']);
    expect(billTracker(b, 'bills', '2026-11-29').waiting).toBe(3500);
  });

  it('named as the bank shows them, each is told apart: Ben paid first, so Ana’s part is the one still to come', () => {
    const b = stream([inFrom('2026-11-28', 3500, 'B Jones Streamo')], [billTxns.fromWeekly('2026-11-28', 3500)], '2026-11-29');
    b.items[0].paidBack = [{ who: 'A Smith (Ana)', amount: 3500 }, { who: 'B Jones (Ben)', amount: 3500 }];
    expect(paidBackDues(b, 'bills', '2026-11-19', '2026-12-17', '2026-11-29').map((d) => [d.who, d.seen?.where])).toEqual([['A Smith (Ana)', undefined], ['B Jones (Ben)', 'here']]);
  });

  it('someone who pays after the bill: the next bill’s part is due by their usual day (the latest of their last few)', () => {
    // Streamo on the 23rd: Ana paid 9 days after October's and 5 after November's; Ben 7 after both.
    const paid = [inFrom('2026-10-30', 3500, 'B Jones Streamo'), inFrom('2026-11-01', 3500, 'A Smith Streamo'),
      inFrom('2026-11-28', 3500, 'A Smith Streamo'), inFrom('2026-11-30', 3500, 'B Jones Streamo')];
    const b = stream(paid, paid.map((t) => billTxns.fromWeekly(t.date, 3500)), '2026-12-18');
    b.items[0].paidBack = [{ who: 'A Smith (Ana)', amount: 3500 }, { who: 'B Jones (Ben)', amount: 3500 }];
    const dec = paidBackDues(b, 'bills', '2026-12-18', '2027-01-17', '2026-12-18');
    expect(dec.map((d) => [d.seen, d.usual])).toEqual([[undefined, '2027-01-01'], [undefined, '2026-12-30']]);
  });

  it('paid well before the bill (18 days, like a phone bill paid on the 1st): no usual day after it', () => {
    const b = stream([inFrom('2026-11-05', 3500, 'A Smith Streamo')], [billTxns.fromWeekly('2026-11-05', 3500)], '2026-12-18');
    expect(paidBackDues(b, 'bills', '2026-12-18', '2027-01-17', '2026-12-18')[0].usual).toBeUndefined();
  });

  it('“It’s been sent”: kept with the bill check’s answers, and still counted as coming in until the bank shows it', () => {
    const b = stream([], [], '2026-12-24');
    const [ana] = paidBackDues(b, 'bills', '2026-12-18', '2027-01-17', '2026-12-24');
    b.billChecks = { [sentKey(ana)]: '2026-12-24' };
    const after = structuredClone(b);
    expect(paidBackDues(after, 'bills', '2026-12-18', '2027-01-17', '2026-12-24').map((d) => d.sent)).toEqual(['2026-12-24', undefined]);
    expect(billTracker(after, 'bills', '2026-12-24').waiting).toBe(7000);
  });

  it('moved on after the bill’s window: it’s here, and the next bill doesn’t count it again', () => {
    const b = stream([inFrom('2026-11-28', 3500, 'A Smith Streamo'), inFrom('2026-12-01', 3500, 'B Jones Streamo')],
      [billTxns.fromWeekly('2026-11-28', 3500), billTxns.fromWeekly('2026-12-06', 3500)], '2026-12-07');
    expect(where(b, '2026-11-19', '2026-12-17', '2026-12-07')).toEqual(['here 2026-11-28', 'here 2026-12-06']);
    expect(where(b, '2026-12-18', '2027-01-18', '2026-12-07')).toEqual(['not seen', 'not seen']);
  });
});

describe('a bill that comes out at more than planned (extra texts on the phone bill)', () => {
  it('says how much more, and the next payday sends it', () => {
    const b = phone(0, true);
    b.accountTransactions!.bills.push(billTxns.out('2026-12-05', 21500, 'Telco Direct Debit'));
    b.balances = { bills: { amount: 5500, asOf: '2026-12-06' } };
    const t = billTracker(b, 'bills', '2026-12-06');
    expect(t.over.map((o) => [o.row.name, o.paid - o.row.amount])).toEqual([['Telco', 1500]]);
    expect(t.catchUp).toBe(true);
    // $55 left after the $215 (it'd be $70 had it come out at $200): the next pay sends its $130 share less
    // the $55, so $15 more than the $60 it would have sent.
    const next = shiftPeriod(t.period, 1, b.settings);
    expect(depositFor(b, 'bills', next, '2026-12-06')).toBe(13000 - 5500);
  });

  it('paid as planned: no warning', () => {
    const b = phone(0, true);
    b.accountTransactions!.bills.push(billTxns.out('2026-12-05', 20000, 'Telco Direct Debit'));
    b.balances = { bills: { amount: 7000, asOf: '2026-12-06' } };
    expect(billTracker(b, 'bills', '2026-12-06').over).toEqual([]);
  });
});
