import { describe, expect, it } from 'vitest';
import { balanceToday, estimateBalance } from './estimate';
import { billTracker } from './billTracker';
import { depositFor, depositPending } from './deposits';
import { freezePaySplit, freezePaySplitFrom, unfreezePaySplit } from './freeze';
import { runStart } from './runs';
import { addDays } from '../../core/dates';
import { periodContaining, shiftPeriod } from '../periods';
import { planFor } from '../plan';
import { autoBalance, balancePay } from '../rebalance';
import { setBalance } from '../../features/accounts/logic/history';
import { accountStanding } from '../../features/accounts/logic/standing';
import { applyBank } from '../../services/bank/bank';
import { budget } from '../../testing/fixtures';

describe('frozen payday split once the cycle has started', () => {
  function withBills() {
    const b = budget();
    b.accounts.push(
      { id: 'bills', name: 'Misc bills', kind: 'bank', color: '#000', groupId: 'needs' },
      { id: 'gem', name: 'Gem Visa', kind: 'external', color: '#000', groupId: 'debt' },
      { id: 'ap', name: 'Afterpay', kind: 'external', color: '#000', groupId: 'debt' },
    );
    b.split.push(
      { accountId: 'bills', amount: 0, mode: 'exact' },
      { accountId: 'gem', amount: 0, mode: 'exact' },
      { accountId: 'ap', amount: 50400, mode: 'fixed' },
    );
    b.items.push({ id: 'power', name: 'Power', amount: 20000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' });
    b.debts = [{
      id: 'gem', name: 'Gem Visa', kind: 'card', rules: 'gem', accountId: 'gem', holdAccountId: 'bills',
      plans: [{ id: 'p1', name: 'TV', type: 'interest-free', original: 100000, remaining: 50400, asOf: '2026-10-01', purchaseDate: '2026-10-01', months: 6 }],
      balance: { amount: 50400, asOf: '2026-11-18' },
      statementDay: 21,
    }, {
      id: 'ap', name: 'Afterpay', kind: 'bnpl', rules: 'afterpay', accountId: 'ap',
      plans: [{ id: 'gadget', name: 'GADGETCO', type: 'afterpay', original: 15600, remaining: 3900, asOf: '2026-11-01', purchaseDate: '2026-11-01' }],
      balance: { amount: 3900, asOf: '2026-11-18' },
    }];
    return b;
  }

  it('keeps the frozen deposits after debts are paid down later in the cycle', () => {
    const b = withBills();
    const p = periodContaining('2026-11-19', b.settings);
    b.payActuals[p.start] = 600000;
    const gemBefore = depositFor(b, 'gem', p, '2026-11-19');
    const apBefore = depositFor(b, 'ap', p, '2026-11-19');
    expect(gemBefore).toBeGreaterThan(0);
    expect(apBefore).toBeGreaterThan(0);
    freezePaySplit(b, p, '2026-11-19');
    expect(b.splitSent?.[p.start]?.gem).toBe(gemBefore);
    expect(b.splitSent?.[p.start]?.ap).toBe(apBefore);

    // Later in the cycle: Afterpay cleared and Gem schedule gone — live would be $0.
    b.debts![1].plans = [];
    b.debts![1].balance = { amount: 0, asOf: '2026-11-19' };
    b.debts![0].plans = [];
    b.debts![0].balance = { amount: 0, asOf: '2026-11-19' };
    expect(depositFor(b, 'gem', p, '2026-11-20')).toBe(gemBefore);
    expect(depositFor(b, 'ap', p, '2026-11-20')).toBe(apBefore);
    // Future pays still recalculate.
    const next = shiftPeriod(p, 1, b.settings);
    expect(depositFor(b, 'ap', next, '2026-11-20')).toBe(0);
  });

  it('recovers a collapsed auto-balance amount when freezing (this morning’s figure)', () => {
    const b = withBills();
    const p = periodContaining('2026-11-19', b.settings);
    b.payActuals[p.start] = 600000;
    // Balancing had Afterpay at $150, then live collapsed to $0.
    b.autoBalanced = { [p.start]: { ap: { prev: 15000, to: 0, reason: 'Trimmed' } } };
    b.overrides = { [p.start]: { ap: 0 } };
    b.debts![1].plans = [];
    b.debts![1].balance = { amount: 0, asOf: '2026-11-19' };
    freezePaySplit(b, p, '2026-11-19');
    expect(b.splitSent?.[p.start]?.ap).toBe(15000);
    expect(depositFor(b, 'ap', p, '2026-11-19')).toBe(15000);
  });

  it('prefers payday bank credits when freezing', () => {
    const b = withBills();
    const p = periodContaining('2026-11-19', b.settings);
    b.payActuals[p.start] = 600000;
    b.accountTransactions = { bills: [{ date: '2026-11-19', amount: 77500, description: 'Payday' }] };
    freezePaySplit(b, p, '2026-11-19');
    expect(b.splitSent?.[p.start]?.bills).toBe(77500);
  });

  it('can restore the freeze from a morning budget copy', () => {
    const morning = withBills();
    const p = periodContaining('2026-11-19', morning.settings);
    morning.payActuals[p.start] = 600000;
    const gemMorning = depositFor(morning, 'gem', p, '2026-11-19');
    expect(gemMorning).toBeGreaterThan(0);

    const now = structuredClone(morning);
    now.debts![0].plans = [];
    now.debts![0].balance = { amount: 0, asOf: '2026-11-19' };
    freezePaySplit(now, p, '2026-11-19'); // would lock $0 without a morning source
    expect(now.splitSent?.[p.start]?.gem).toBe(0);

    freezePaySplitFrom(now, p, morning, '2026-11-19');
    expect(now.splitSent?.[p.start]?.gem).toBe(gemMorning);
    expect(depositFor(now, 'gem', p, '2026-11-20')).toBe(gemMorning);
  });

  // A pay $30 short, so balancing takes it off Spare (savings give way first). `set`: an amount set for this pay by hand.
  function shortPay(set?: number) {
    const b = budget();
    const p = periodContaining('2026-11-19', b.settings);
    b.accounts.push({ id: 'spare', name: 'Spare', kind: 'bank', color: '#000', groupId: 'savings' });
    b.split.push({ accountId: 'spare', amount: 10000, mode: 'fixed' });
    if (set !== undefined) b.overrides = { [p.start]: { spare: set } };
    b.settings.expectedPay = planFor(b, p, '2026-11-18').totalSplit - 3000;
    return { b: autoBalance(b, '2026-11-18'), p };
  }

  it('locks in what the Planner said to send, not the amount set by hand before balancing lowered it', () => {
    const { b, p } = shortPay(25000);
    const planned = depositFor(b, 'spare', p, '2026-11-19'); // payday morning, before it's locked
    expect(planned).toBe(22000);
    freezePaySplit(b, p, '2026-11-20');
    expect(depositFor(b, 'spare', p, '2026-11-20')).toBe(planned);
  });

  it('the first change after payday leaves what payday sent alone', () => {
    const { b, p } = shortPay();
    expect(depositFor(b, 'spare', p, '2026-11-19')).toBe(7000);
    // First opened the day after payday: locked, and its automatic amounts cleared. That's the day's saved copy.
    freezePaySplit(b, p, '2026-11-20');
    const copy = structuredClone(b);
    freezePaySplitFrom(b, p, copy, '2026-11-20'); // state/store.tsx, after the day's first change
    expect(depositFor(b, 'spare', p, '2026-11-20')).toBe(7000);
  });

  it('an account the copy hasn’t got keeps the amount it was sent', () => {
    const { b, p } = shortPay();
    freezePaySplit(b, p, '2026-11-20');
    freezePaySplitFrom(b, p, { ...budget(), accounts: [budget().accounts[0]], split: [] }, '2026-11-20');
    expect(depositFor(b, 'spare', p, '2026-11-20')).toBe(7000);
  });

  it('unfreezes when the payslip is cleared on payday', () => {
    const b = withBills();
    const p = periodContaining('2026-11-19', b.settings);
    b.payActuals[p.start] = 600000;
    freezePaySplit(b, p, '2026-11-19');
    expect(b.splitSent?.[p.start]).toBeDefined();
    delete b.payActuals[p.start];
    unfreezePaySplit(b, p.start);
    expect(b.splitSent?.[p.start]).toBeUndefined();
  });
});

describe('payday morning before the deposit lands', () => {
  function withRent() {
    const b = budget();
    b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'rent', amount: 0, mode: 'smooth' });
    b.items.push({ id: 'r', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-01-05', accountId: 'rent' });
    return b;
  }

  it('a balance refreshed on payday before the split still counts what payday sends', () => {
    // $500 left on Wed 18 Nov; bank sync on Thu 19 Nov (payday) before the split lands.
    const b = withRent();
    setBalance(b, 'rent', 50000, '2026-11-18', 'h1');
    setBalance(b, 'rent', 50000, '2026-11-19', 'h2');
    const p = periodContaining('2026-11-19', b.settings);
    expect(depositPending(b, 'rent', b.balances!.rent)).toBe(true);
    // What's in the bank right now is still $500…
    expect(balanceToday(b, 'rent', '2026-11-19')).toBe(50000);
    // …but the period's end still counts today's deposit (to the cent), so it isn't falsely short.
    // Level amount ≈ $1,739.29 (to the cent); 4 × $400 out → ends $639.29.
    expect(depositFor(b, 'rent', p, '2026-11-19')).toBe(173929);
    expect(estimateBalance(b, 'rent', p.end, '2026-11-19')).toBe(63929);
    expect(balancePay(b, p, '2026-11-19').shortAccounts).toEqual([]);
  });

  it('bank sync on payday dates an unchanged balance the day before payday, never payday itself', () => {
    const b = withRent();
    const sync = (day: string) => applyBank(b, {
      accounts: [{ id: 'a1', name: 'Rent', number: '06-0115-0000001-00', type: 'CHECKING', institution: 'ANZ', balance: 500, transactions: true }],
      transactions: [],
    }, { a1: 'account:rent' }, day);
    setBalance(b, 'rent', 50000, '2026-11-18', 'h1');
    sync('2026-11-19');
    expect(b.balances?.rent).toEqual({ amount: 50000, asOf: '2026-11-18' });
    expect(balancePay(b, periodContaining('2026-11-19', b.settings), '2026-11-19').shortAccounts).toEqual([]);
    // Last checked two days before: still true the day before payday, so a week that ended by then is over.
    setBalance(b, 'rent', 50000, '2026-11-16', 'h0');
    sync('2026-11-19');
    expect(b.balances?.rent).toEqual({ amount: 50000, asOf: '2026-11-18' });
  });

  it('a Level amount counts a deposit still to land at what that pay sends, so the next pay stays even', () => {
    const b = budget();
    b.accounts.push({ id: 'store', name: 'Allowance', kind: 'bank', color: '#000', groupId: 'needs', round: 1000 });
    b.split.push({ accountId: 'store', amount: 0, mode: 'smooth' });
    b.items.push({ id: 'w', name: 'Weekly allowance', amount: 20000, frequency: 'weekly', start: '2026-01-07', accountId: 'store' });
    b.settings.budgetStart = '2026-10-19';
    const today = '2026-11-19';
    setBalance(b, 'store', 0, today, 'h1'); // Wednesday's transfer out, the deposit not in yet
    const p = periodContaining(today, b.settings);
    const sent = depositFor(b, 'store', p, today);
    expect(depositPending(b, 'store', b.balances!.store, today)).toBe(true);
    expect(runStart(b, 'store', today, true).bal).toBe(sent);
    expect(depositFor(b, 'store', shiftPeriod(p, 1, b.settings), today) % 1000).toBe(0); // in $10 steps, not the long-run usual's
  });

  it('once the deposit is in the balance, it is not counted twice', () => {
    const b = withRent();
    setBalance(b, 'rent', 50000, '2026-11-18', 'h1');
    setBalance(b, 'rent', 223929, '2026-11-19', 'h2'); // $500 + steady $1,739.29
    const p = periodContaining('2026-11-19', b.settings);
    expect(depositPending(b, 'rent', b.balances!.rent)).toBe(false);
    expect(estimateBalance(b, 'rent', p.end, '2026-11-19')).toBe(63929);
    expect(balancePay(b, p, '2026-11-19').shortAccounts).toEqual([]);
    // The tracker: the deposit is in the balance, so nothing is still coming in.
    const t = billTracker(b, 'rent', '2026-11-19');
    expect([t.balance, t.pending, t.spare]).toEqual([223929, 0, 63929]);
  });

  it('the tracker counts the deposit as coming in: the balance stays the bank’s, spare is the pay’s end', () => {
    // $500 in Rent, synced on payday before the split lands; four Mondays of $400 rent to come before 18 Dec.
    const b = withRent();
    setBalance(b, 'rent', 50000, '2026-11-18', 'h1');
    setBalance(b, 'rent', 50000, '2026-11-19', 'h2');
    const t = billTracker(b, 'rent', '2026-11-19');
    expect(t.balance).toBe(50000);
    expect(t.pending).toBe(173929);
    expect(t.toCome).toBe(160000);
    // Not short by about the deposit ($500 − $1,600 = −$1,100): the same end as the Planner's.
    expect(t.spare).toBe(63929);
    expect(t.spare).toBe(estimateBalance(b, 'rent', t.period.end, '2026-11-19'));
    expect(t.rows.every((r) => r.covered)).toBe(true);
    // The day after, the balance rolls forward with the deposit in it: the same spare.
    expect(billTracker(b, 'rent', '2026-11-20').spare).toBe(63929);
  });

  it('a shared bill isn’t flagged short while payday’s money is on its way', () => {
    // Bills: $300 fixed, $60 in it synced on payday; Phone $200 on the 25th, Ana's $50 of it not in yet.
    const b = budget();
    b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'bills', amount: 30000, mode: 'fixed' });
    b.items.push({ id: 'phone', name: 'Phone', amount: 20000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills', paidBack: [{ who: 'Ana', amount: 5000 }] });
    setBalance(b, 'bills', 6000, '2026-11-18', 'h1');
    setBalance(b, 'bills', 6000, '2026-11-19', 'h2');
    const st = accountStanding(b, 'bills', '2026-11-19');
    expect([st.t.waiting, st.t.pending, st.t.spare]).toEqual([5000, 30000, 21000]);
    // $60 + payday's $300 − the $200 bill: its own money pays it until Ana's comes, so her part isn't red.
    expect(st.ownLeft).toBe(16000);
  });

  it('a first balance typed in on payday is taken as it is: no earlier reading shows the deposit missing', () => {
    // $1,700 of a $1,739.29 send, $5 spent already: counted again, it would show $1,700 spare that isn't there.
    const b = withRent();
    setBalance(b, 'rent', 170000, '2026-11-19', 'h1');
    const t = billTracker(b, 'rent', '2026-11-19');
    expect([t.pending, t.spare]).toEqual([0, 10000]);
  });

  it('a bill on payday morning is paid from the balance alone: the deposit lands after it', () => {
    // Bills: $300 fixed each payday. $60 in it, synced on payday before the split; Internet $50 comes out that
    // morning, Power $250 on the 25th.
    const b = budget();
    b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'bills', amount: 30000, mode: 'fixed' });
    b.items.push(
      { id: 'net', name: 'Internet', amount: 5000, frequency: 'monthly', start: '2026-01-19', accountId: 'bills' },
      { id: 'power', name: 'Power', amount: 25000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' },
    );
    setBalance(b, 'bills', 6000, '2026-11-18', 'h1');
    setBalance(b, 'bills', 6000, '2026-11-19', 'h2');
    const t = billTracker(b, 'bills', '2026-11-19');
    expect([t.balance, t.pending, t.toCome, t.spare]).toEqual([6000, 30000, 30000, 6000]);
    expect(t.rows.map((r) => [r.name, r.covered])).toEqual([['Internet', true], ['Power', true]]);
    // $40 can't pay the $50 Internet bill before pay is in, though the pay as a whole is fine.
    setBalance(b, 'bills', 4000, '2026-11-19', 'h3');
    const low = billTracker(structuredClone(b), 'bills', '2026-11-19');
    expect(low.rows.map((r) => [r.name, r.covered])).toEqual([['Internet', false], ['Power', true]]);
    expect(low.spare).toBe(4000);
  });
});

describe('bill tracker', () => {
  it('on payday, counts the deposit that lands that day', () => {
    const b = budget();
    b.accounts.push({ id: 'bills', name: 'Bills', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'bills', amount: 30000, mode: 'fixed' });
    b.items.push({ id: 'i', name: 'Power', amount: 25000, frequency: 'monthly', start: '2026-01-25', accountId: 'bills' });
    b.balances = { bills: { amount: 1000, asOf: '2026-11-12' } };
    const payday = billTracker(b, 'bills', '2026-11-19');
    expect(payday.balance).toBe(31000);
    expect(payday.spare).toBe(6000);
    expect(payday.rows[0].covered).toBe(true);
    expect(billTracker(b, 'bills', '2026-11-20').balance).toBe(31000);
  });

  it("payday deposit then today's weekly transfer: balance $800 is enough for the 4 weeks left", () => {
    // $1,000 put in on payday, $200 transferred to weekly allowance today → $800 left for 4 Thursdays.
    const b = budget();
    b.accounts.push({ id: 'storage', name: 'Allowance storage', kind: 'bank', color: '#000', groupId: 'lifestyle' });
    b.split.push({ accountId: 'storage', amount: 100000, mode: 'fixed' });
    b.items.push({ id: 'wa', name: 'Weekly allowance transfer', amount: 20000, frequency: 'weekly', start: '2026-01-01', accountId: 'storage' });
    b.balances = { storage: { amount: 80000, asOf: '2026-11-19' } };
    b.accountTransactions = { storage: [{ date: '2026-11-19', amount: -20000, description: 'Weekly allowance' }] };

    const t = billTracker(b, 'storage', '2026-11-19');
    expect(t.paid).toBe(20000);
    expect(t.toCome).toBe(80000);
    expect(t.spare).toBe(0);
    expect(t.rows.find((r) => r.date === '2026-11-19')?.status).toBe('paid');
    expect(t.rows.filter((r) => r.status !== 'paid').every((r) => r.covered)).toBe(true);
  });

  it("same after a bank balance sync with no matching transaction line", () => {
    const b = budget();
    b.accounts.push({ id: 'storage', name: 'Allowance storage', kind: 'bank', color: '#000', groupId: 'lifestyle' });
    b.split.push({ accountId: 'storage', amount: 100000, mode: 'fixed' });
    b.items.push({ id: 'wa', name: 'Weekly allowance transfer', amount: 20000, frequency: 'weekly', start: '2026-01-01', accountId: 'storage' });
    // Synced balance today is post-transfer; payday sent $1,000.
    b.balances = { storage: { amount: 80000, asOf: '2026-11-19' } };
    b.overrides = { '2026-11-19': { storage: 100000 } };
    const t = billTracker(b, 'storage', '2026-11-19');
    expect(t.spare).toBe(0);
    expect(t.toCome).toBe(80000);
  });

  it('on a day a payment is due, the card headline and "In the account" are the same amount', () => {
    // Rent of $400 every Monday; $725 was in the account on Sat 14 Nov, and Mon 16 Nov is rent day.
    const b = budget();
    b.accounts.push({ id: 'rent', name: 'Rent', kind: 'bank', color: '#000', groupId: 'needs' });
    b.split.push({ accountId: 'rent', amount: 180000, mode: 'fixed' });
    b.items.push({ id: 'r', name: 'Rent', amount: 40000, frequency: 'weekly', start: '2026-01-05', accountId: 'rent' });
    b.balances = { rent: { amount: 72500, asOf: '2026-11-14' } };

    // Today's rent is still to come in both figures: $725 in the account, $400 to come, $325 left.
    const t = billTracker(b, 'rent', '2026-11-16');
    expect(balanceToday(b, 'rent', '2026-11-16')).toBe(72500);
    expect(t.balance).toBe(72500);
    expect(t.rows.find((r) => r.date === '2026-11-16')).toMatchObject({ status: 'today', covered: true });
    expect(t.toCome).toBe(40000);
    expect(t.spare).toBe(32500);
    // Projections still count it as gone by the end of the day.
    expect(estimateBalance(b, 'rent', '2026-11-16', '2026-11-16')).toBe(32500);

    // The day after, it has come out of both.
    const next = billTracker(b, 'rent', '2026-11-17');
    expect(balanceToday(b, 'rent', '2026-11-17')).toBe(32500);
    expect(next.balance).toBe(32500);
    expect(next.toCome).toBe(0);

    // They agree every day, payday (Thu 19 Nov, $1,800 in) and later rent days included,
    // and what's in the account less what's still to come is what's left.
    for (let d = '2026-11-14'; d <= '2026-12-31'; d = addDays(d, 1)) {
      const on = billTracker(b, 'rent', d);
      expect(on.balanceSource, d).toBe('entered');
      expect(on.balance, d).toBe(balanceToday(b, 'rent', d));
      expect(on.balance - on.toCome, d).toBe(on.spare);
    }
    expect(balanceToday(b, 'rent', '2026-11-19')).toBe(32500 + 180000);
    // Rent day Mon 23 Nov: last week's rent is gone, today's isn't yet.
    expect(balanceToday(b, 'rent', '2026-11-23')).toBe(212500);
    expect(billTracker(b, 'rent', '2026-11-24').balance).toBe(212500 - 40000);

    // No balance entered: no headline, and the tracker falls back to its own estimate.
    b.balances = {};
    expect(balanceToday(b, 'rent', '2026-11-16')).toBeUndefined();
    expect(billTracker(b, 'rent', '2026-11-16').balanceSource).toBe('estimated');
  });
});
