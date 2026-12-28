import { endingOf } from './csv';
import { addDays, todayISO, toISO, type ISODate } from '../../core/dates';
import { periodContaining } from '../../engine/periods';
import { recordGoalMoves, setGoalBankBalance, settleGoalMoves, type SeenMove } from './goalMoves';
import { setBalance } from '../../features/accounts/logic/history';
import { isKiwiSaver, recordReading } from '../../features/savings/logic/kiwisaver';
import { applyProposal, applyStatement } from '../reader/apply';
import { newTransactions } from '../reader/check/duplicates';
import type { BankConfig } from './bankConfig';
import { addAccountFor } from '../../engine/newAccount';
import { debtLinked, debtNamed, recordCardPayments, type SeenPayment } from './cardPayments';
import { syncCardPlans } from '../../features/debts/logic/gem/cardPlans';
import { cardOwed } from './cardOwed';
import type { Budget, Txn } from '../../core/types';

// ---------------------------------------------------------------------------------------------
// Bank connection through Akahu (NZ open banking), read-only. The Akahu tokens live in a small server
// function you own (Supabase), never in this app or the browser; the app proves it's you with a
// passphrase kept in this browser only. New transactions are added to the account or card you've
// linked each bank account to, the same way an uploaded export's are.
// ---------------------------------------------------------------------------------------------

export { BANK_URL, readBankConfig, writeBankConfig, type BankConfig } from './bankConfig';

/** Synced automatically while the app is open, at most this often. */
export const AUTO_EVERY_MS = 60 * 60 * 1000;

export interface BankAccount {
  id: string; name: string; number: string | null; type: string; institution: string | null; balance: number | null; transactions: boolean;
  /** What can be spent now: the balance less pending payments (today's card purchases). From newer server functions only. */
  available?: number | null;
  /** When the bank last sent this account's balance. */
  updated?: string | null;
}
export interface BankTxn { account: string; id: string; date: ISODate; description: string; amount: number; balance: number | null; merchant: string | null; category?: string | null }
export interface BankPending { account: string; date: ISODate; description: string; amount: number; merchant: string | null }
export interface BankData { accounts: BankAccount[]; transactions: BankTxn[]; /** Not settled yet. */ pending?: BankPending[]; /** The bank sent newer balances after being asked to refresh. */ refreshed?: boolean }

export class BankError extends Error {
  kind: 'not_allowed' | 'not_set_up' | 'unreachable' | 'too_many' | 'failed';
  constructor(kind: BankError['kind'], detail?: string) { super(detail ?? kind); this.kind = kind; }
}

export const bankMessage = (e: unknown): string => {
  const k = e instanceof BankError ? e.kind : 'failed';
  return k === 'not_allowed' ? 'The passphrase doesn’t match the PAYDAYS_KEY secret in Supabase.'
    : k === 'not_set_up' ? 'The Akahu tokens aren’t saved in Supabase yet (AKAHU_APP_TOKEN and AKAHU_USER_TOKEN).'
      : k === 'unreachable' ? 'Couldn’t reach your bank connection. Check you’re online and try again.'
        : k === 'too_many' ? 'Too many wrong passphrases from this network: wait 15 minutes, then try again.'
          : `Akahu didn’t answer properly${e instanceof Error && e.message !== 'failed' ? ` (${e.message})` : ''}. Try again later.`;
};

/** Your accounts and their settled transactions since a day (all Akahu has, up to 2 years, the first time). */
export async function fetchBank(conf: BankConfig, since?: ISODate, fetchImpl: typeof fetch = (...a) => fetch(...a), refresh = false): Promise<BankData> {
  let res: Response;
  const q = [since && `since=${since}`, refresh && 'refresh=1'].filter(Boolean).join('&');
  try {
    res = await fetchImpl(`${conf.url}${q ? `?${q}` : ''}`, { headers: { 'x-paydays-key': conf.key } });
  } catch { throw new BankError('unreachable'); }
  let body: { error?: string } & Partial<BankData> = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  if (res.status === 401) throw new BankError('not_allowed');
  if (res.status === 503) throw new BankError('not_set_up');
  // The server function turns a network away for a while after many wrong passphrases (guessing).
  if (res.status === 429) throw new BankError('too_many');
  if (!res.ok || !Array.isArray(body.accounts) || !Array.isArray(body.transactions)) throw new BankError('failed', body.error);
  return { accounts: body.accounts, transactions: body.transactions, ...(Array.isArray((body as { pending?: unknown }).pending) ? { pending: (body as { pending: BankPending[] }).pending } : {}), ...(typeof (body as { refreshed?: unknown }).refreshed === 'boolean' ? { refreshed: (body as { refreshed: boolean }).refreshed } : {}) };
}

/** A card or loan at the bank (Akahu's types), not an everyday or savings account. */
const isCard = (acc: BankAccount) => /CREDIT|LOAN/i.test(acc.type);

/** Cash with an investment provider that isn't invested yet (Kernel's wallet), sent as its own account. */
const isWallet = (acc: BankAccount) => acc.type === 'WALLET' || /\bwallet\b/i.test(acc.name);

/**
 * The savings goal a wallet belongs with: the one whose fund, at the same provider, is already linked. Never KiwiSaver
 * (locked in), and none when it isn't clear: two such goals, or a wallet for each currency.
 */
function walletLink(b: Budget, acc: BankAccount, accounts: BankAccount[]): string {
  const there = accounts.filter((a) => a.institution && a.institution === acc.institution);
  if (!isWallet(acc) || there.filter(isWallet).length !== 1) return '';
  const goals = (b.savings ?? []).filter((g) => !isKiwiSaver(g) && there.some((a) => b.bankLinks?.[a.id] === `saving:${g.id}`));
  return goals.length === 1 ? `saving:${goals[0].id}` : '';
}

/**
 * Where a bank account's transactions go: the account or card with its number's ending saved (from an
 * earlier upload), else for a card the one debt its name or bank names ("Gem Visa" at Latitude), and for a
 * wallet the goal its provider's fund fills (`accounts`: all the bank sent).
 */
export function suggestLink(b: Budget, acc: BankAccount, accounts: BankAccount[] = []): string {
  const ending = acc.number ? endingOf(acc.number) : undefined;
  const hits = ending ? [
    ...b.accounts.filter((a) => a.ending === ending && !a.archived).map((a) => `account:${a.id}`),
    ...(b.debts ?? []).filter((d) => d.ending === ending && !d.payroll).map((d) => `debt:${d.id}`),
  ] : [];
  if (hits.length === 1) return hits[0];
  const named = isCard(acc) ? debtNamed(b, `${acc.name} ${acc.institution ?? ''}`) : undefined;
  return named ? `debt:${named.id}` : walletLink(b, acc, accounts);
}

/**
 * Accounts new to the bank connection that clearly belong somewhere: a card to one debt not linked yet (Gem Visa
 * added in Akahu), a wallet to its provider's goal. Linked by themselves on the next sync, so you don't have to open Settings. Account id → link.
 */
export function newLinks(b: Budget, accounts: BankAccount[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const acc of accounts) {
    if (b.bankLinks?.[acc.id]) continue;
    const link = suggestLink(b, acc, accounts);
    if (isWallet(acc) && link.startsWith('saving:')) out[acc.id] = link;
    if (isCard(acc) && acc.transactions && link.startsWith('debt:') && !debtLinked(b, link.slice(5)) && !Object.values(out).includes(link)) out[acc.id] = link;
  }
  return out;
}

export interface BankResult { name: string; added: number; balance?: number; cardPayments?: SeenPayment[]; goalMoves?: SeenMove[] }

/** The day the bank had an account's balance as at: when it last sent it (in NZ), or today. */
const bankDay = (acc: BankAccount, today: ISODate): ISODate => {
  const t = acc.updated ? Date.parse(acc.updated) : NaN;
  if (Number.isNaN(t)) return today;
  const d = toISO(new Date(t));
  return d < today ? d : today;
};

/**
 * Banks and providers that have stopped sending anything while the others still do: `b` as it was before this sync, as every
 * sync asks them all. (One that only answers after this reply isn't one: what it sent last time was as new as the rest.)
 * Akahu has lost its connection to them, which only you can set right there. `since`: when each last sent (ISO time).
 */
export function stoppedBanks(b: Budget, accounts: BankAccount[]): { name: string; since: string }[] {
  const others = Math.max(0, ...Object.values(b.bankSeen ?? {}).map((t) => Date.parse(t) || 0));
  const last = new Map<string, BankAccount>();
  for (const a of accounts) {
    if (!a.institution || !a.updated || !b.bankLinks?.[a.id]?.includes(':')) continue;
    const had = last.get(a.institution);
    if (!had || Date.parse(a.updated) > Date.parse(had.updated!)) last.set(a.institution, a);
  }
  return [...last].filter(([, a]) => others - Date.parse(a.updated!) > 2 * 86400000).map(([name, a]) => ({ name, since: a.updated! }));
}

/** A new savings goal (with its own account, sent nothing from pay) for a bank account, e.g. KiwiSaver. Returns its link. */
export function addGoalFor(b: Budget, acc: BankAccount, id: string, accountId: string, today: ISODate = todayISO()): string {
  const kiwi = /kiwi ?saver/i.test(`${acc.name} ${acc.type}`) || acc.type === 'KIWISAVER';
  const name = kiwi ? 'KiwiSaver' : acc.name;
  const balance = Math.round((acc.balance ?? 0) * 100);
  addAccountFor(b, 'savings', accountId, name);
  // KiwiSaver comes out of your salary, so payday never sends it anything.
  if (!kiwi) b.split.push({ accountId, amount: 0 });
  b.savings = [...(b.savings ?? []), {
    id, name, accountId, balance, asOf: today, note: `Balance from ${acc.institution ?? 'your bank'} through the bank connection.`,
    ...(kiwi ? { kiwisaver: true, readings: [{ date: today, balance }] } : {}),
  }];
  return `saving:${id}`;
}

/** A goal's balance from the bank. A KiwiSaver goal keeps each one, for its history of returns. */
function setGoalBalance(goal: NonNullable<Budget['savings']>[number], cents: number, today: ISODate): void {
  if (isKiwiSaver(goal)) recordReading(goal, { date: today, balance: cents });
  else { goal.balance = cents; goal.asOf = today; }
}

/** Add the new transactions to each linked account or card, and savings goals' balances. Returns how many were added to each. */
export function applyBank(b: Budget, data: BankData, links: Record<string, string>, today: ISODate = todayISO(), now: string = new Date().toISOString()): BankResult[] {
  const out: BankResult[] = [];
  const goalsBefore = new Map((b.savings ?? []).map((g) => [g.id, g.balance]));
  const synced = new Set<string>();
  const seenMoves: SeenMove[] = [];
  // A wallet linked somewhere else now isn't this goal's any more.
  for (const g of b.savings ?? []) if (g.wallet?.from && links[g.wallet.from] !== `saving:${g.id}`) delete g.wallet;
  for (const acc of data.accounts) {
    // Noted for each account that came through, so its card shows when it last synced.
    const link = links[acc.id];
    // That's when the bank last sent its balance, when it says, so a pill never looks fresher than the bank is.
    if (link && link !== 'ignore' && link.includes(':')) b.bankSeen = { ...(b.bankSeen ?? {}), [link]: acc.updated && Date.parse(acc.updated) ? acc.updated : now };
    const [type, id] = (links[acc.id] ?? '').split(':') as ['account' | 'debt' | 'saving' | '', string?];
    // A savings goal (KiwiSaver, an investment): its balance follows the account's.
    if (type === 'saving' && id) {
      const goal = (b.savings ?? []).find((g) => g.id === id);
      if (goal && acc.balance !== null) {
        const cents = Math.round(acc.balance * 100);
        if (isKiwiSaver(goal)) {
          if (goal.balance !== cents) { setGoalBalance(goal, cents, today); out.push({ name: goal.name, added: 0, balance: cents }); }
        } else if (isWallet(acc) && data.accounts.some((a) => links[a.id] === link && !isWallet(a))) {
          // Beside the fund's own balance, not instead of it.
          goal.wallet = { amount: cents, asOf: bankDay(acc, today), from: acc.id };
          synced.add(goal.id);
        } else {
          // Kept as the bank had it: money paid in or out since (seen in ANZ) goes on top, below.
          setGoalBankBalance(goal, cents, bankDay(acc, today));
          synced.add(goal.id);
        }
      }
      continue;
    }
    if ((type !== 'account' && type !== 'debt') || !id) continue;
    const target = type === 'debt' ? (b.debts ?? []).find((d) => d.id === id) : b.accounts.find((a) => a.id === id);
    if (!target) continue;
    const rows: Txn[] = data.transactions
      .filter((t) => t.account === acc.id && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && t.amount)
      .map((t) => ({ date: t.date, description: (t.description ?? '').replace(/\s{2,}/g, ' ').trim() || 'Transaction', amount: Math.round(t.amount * 100), ...(t.merchant ? { merchant: t.merchant } : {}), ...(t.category ? { category: t.category } : {}) }))
      .sort((x, y) => x.date.localeCompare(y.date));
    const existing = type === 'debt' ? (target as NonNullable<Budget['debts']>[number]).transactions ?? [] : b.accountTransactions?.[id] ?? [];
    const add = newTransactions(existing, rows, type);
    const ending = acc.number ? endingOf(acc.number) : undefined;
    if (type === 'account' && acc.number && (target as Budget['accounts'][number]).number !== acc.number) (target as Budget['accounts'][number]).number = acc.number;
    // Its balance follows the bank's too (what's owed, for a card), unless you've turned updates off.
    const live = b.bankAuto !== false && acc.balance !== null;
    // A bank account's balance is what you can spend now (pending card purchases taken off, as your
    // banking app shows it); a card's is what's owed.
    const shown = type === 'account' && typeof acc.available === 'number' ? acc.available : acc.balance;
    const cents = live ? Math.round(shown! * 100) : 0;
    // What hasn't settled yet replaces what was pending last time (once settled, it's in the transactions).
    const pend: Txn[] | undefined = data.pending?.filter((t) => t.account === acc.id && t.amount)
      .map((t) => ({ date: t.date, description: (t.description ?? '').replace(/\s{2,}/g, ' ').trim() || 'Pending', amount: Math.round(t.amount * 100), ...(t.merchant ? { merchant: t.merchant } : {}) }));
    if (type === 'debt') {
      const debt = target as NonNullable<Budget['debts']>[number];
      // What it owed at the last sync, and at the end of the day before (only purchases pending 2 days before
      // it count as listed then: what was listed that day isn't kept). See `cardOwed`.
      const before = debt.balance ? [{ owed: debt.balance.amount, pending: debt.pending ?? [] }] : [];
      const day = (debt.history ?? []).filter((h) => h.asOf < today).pop();
      if (day) before.push({ owed: day.amount, pending: (debt.pending ?? []).filter((t) => t.date <= addDays(day.asOf, -2)) });
      if (pend) { if (pend.length) debt.pending = pend; else delete debt.pending; }
      const event = `bank-${acc.id}-${today}`;
      if (add.length || (ending && !debt.ending)) applyProposal(b, { kind: 'transactions', target: { type, id }, ...(ending ? { ending } : {}), add, history: [], eventId: event }, today);
      if (live) {
        // Banks show what's owed on a card as a negative balance, leaving out purchases still pending
        // (Gem: a big purchase can stay pending for days). Those are owed too, once (`cardOwed`).
        const owedNow = cardOwed(Math.abs(cents), debt.pending ?? [], add, ...before);
        // Gem's 6-month plans from its plan transfers, one per statement month. What's left on those is a guess
        // (the bank doesn't say), so what the plans add up to over the balance comes off them first; plans you
        // or a statement set come after, and a still-pending purchase's plan never.
        const { guessed, pending } = syncCardPlans(debt, today);
        const sure = debt.plans.filter((p) => !guessed.has(p.id) && !pending.has(p.id)).map((p) => ({ planId: p.id, remaining: p.remaining }));
        applyStatement(b, id, { balance: owedNow, date: today, plans: sure, newPlans: [], keep: [...pending] }, today);
        debt.checkedOn = today;
      }
    } else if (add.length || (ending && !target.ending)) {
      applyProposal(b, { kind: 'transactions', target: { type, id }, ...(ending ? { ending } : {}), add, history: [], eventId: `bank-${acc.id}-${today}` }, today);
    }
    const changed = live && type === 'account' && b.balances?.[id]?.amount !== cents;
    if (changed) setBalance(b, id, cents, today, `bank-${acc.id}-${today}`);
    // The same as before, but checked again today: it's today's balance, not an estimate from an older one.
    // On payday it's dated the day before: unchanged, today's deposit isn't in yet, so projections still count
    // what payday sends (pay often lands late afternoon). Left on its older date, last week's unspent Food shop
    // still counted as to be spent before payday, so the Level amount sent that much more.
    else if (live && type === 'account' && b.balances?.[id]) {
      const day = today === periodContaining(today, b.settings).start ? addDays(today, -1) : today;
      if (b.balances[id].asOf < day) b.balances[id] = { ...b.balances[id], asOf: day };
    }
    if (type === 'account' && pend) {
      const all = { ...(b.pendingTransactions ?? {}) };
      if (pend.length) all[id] = pend; else delete all[id];
      b.pendingTransactions = all;
    }
    // Payments from this account to cards that can't be linked themselves (Gem Visa, Q Mastercard).
    // Settled and pending: a $50 Q Mastercard debit still counts once when ANZ shows it as pending.
    const stored = type === 'account' ? b.accountTransactions?.[id] ?? [] : [];
    const pending = type === 'account' ? b.pendingTransactions?.[id] ?? [] : [];
    const cardPayments = type === 'account' ? recordCardPayments(b, id, [...stored, ...pending], today) : [];
    // Money paid into or taken out of a savings goal's fund (ANZ → Kernel).
    if (type === 'account') seenMoves.push(...recordGoalMoves(b, id, stored));
    // The account behind a savings goal: the goal's balance is the bank's.
    if (live && type === 'account') for (const g of b.savings ?? []) if (g.accountId === id && g.balance !== cents) setGoalBalance(g, cents, today);
    out.push({ name: target.name, added: add.length, ...(changed ? { balance: cents } : {}), ...(cardPayments.length ? { cardPayments } : {}) });
  }
  // Each goal with moves seen (or a balance from the bank): its balance, with the moves since it was last updated.
  for (const g of b.savings ?? []) {
    const fresh = seenMoves.filter((m) => m.goal === g.name);
    if (!fresh.length && !synced.has(g.id)) continue;
    settleGoalMoves(g, fresh, today);
    for (const m of fresh) m.counted = (g.bankMoves ?? []).find((x) => x.date === m.date && x.amount === m.amount)?.counted ?? 0;
    const was = goalsBefore.get(g.id);
    if (was !== g.balance || fresh.length) out.push({ name: g.name, added: 0, ...(was !== g.balance ? { balance: g.balance } : {}), ...(fresh.length ? { goalMoves: fresh } : {}) });
  }
  return out;
}

/** Linked to the bank connection (and updating by itself): when it last came through, if it has. */
export function bankSync(b: Budget, link: string): { linked: boolean; at?: string } {
  const linked = b.bankAuto !== false && Object.values(b.bankLinks ?? {}).includes(link);
  return { linked, at: linked ? b.bankSeen?.[link] : undefined };
}

/** The day to fetch from: a week before the last sync (so late-settling ones are caught), or everything the first time. */
export const sinceFor = (conf: BankConfig): ISODate | undefined => (conf.lastSync ? addDays(conf.lastSync.slice(0, 10), -7) : undefined);

