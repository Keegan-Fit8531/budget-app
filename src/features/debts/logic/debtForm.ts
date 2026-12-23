import { parseMoney } from '../../../core/money';
import type { Budget, Debt } from '../../../core/types';
import { addAccountFor } from '../../../engine/newAccount';

/** The debt form's boxes as typed (Add a debt, and a debt's Details): `DebtModal.tsx`. */
export interface DebtForm { name: string; kind: Debt['kind']; rules: string; limit: string; rate: string; stmt: string; hold: string }

export type DebtFields = Pick<Debt, 'name' | 'kind' | 'rules' | 'limit' | 'rate' | 'statementDay' | 'holdAccountId'>;

/**
 * What the form saves, or what's wrong with it (a string to show). Only the fields shown for the type are checked
 * and saved. A limit or rate that isn't shown is left as it was; card rules, a statement day and a holding account
 * don't apply to other types, so they're cleared.
 */
export function readDebtForm(f: DebtForm, debt?: Debt): DebtFields | string {
  const card = f.kind === 'card';
  if (!f.name.trim()) return 'Enter a name.';
  const limit = f.kind === 'person' ? debt?.limit : f.limit.trim() === '' ? undefined : parseMoney(f.limit);
  if (limit === null || (limit !== undefined && limit < 0)) return 'Check the credit limit.';
  const rate = f.kind === 'bnpl' ? debt?.rate : f.rate.trim() === '' ? undefined : Number(f.rate);
  const statementDay = !card || f.stmt.trim() === '' ? undefined : Number(f.stmt);
  if (statementDay !== undefined && (!Number.isInteger(statementDay) || statementDay < 1 || statementDay > 28)) return 'Statement day should be a day of the month from 1 to 28.';
  if (rate !== undefined && (Number.isNaN(rate) || rate < 0 || rate > 100)) return 'Interest rate should be between 0 and 100%.';
  if (card && f.hold && !statementDay) return 'Set a statement day to store the payment in another account until then.';
  const rules = (card || f.kind === 'bnpl' ? f.rules || undefined : undefined) as Debt['rules'];
  return { name: f.name.trim(), kind: f.kind, rules, limit, rate, statementDay, holdAccountId: card && f.hold ? f.hold : undefined };
}

/** Adds a debt with a payday account of its own, sent what its plans need (nothing until it has one). */
export function addDebt(b: Budget, id: string, fields: Omit<Debt, 'id' | 'accountId' | 'plans'>): void {
  addAccountFor(b, 'debt', id, fields.name);
  b.split.push({ accountId: id, amount: 0, mode: 'exact' });
  b.debts = [...(b.debts ?? []), { id, ...fields, accountId: id, plans: [] }];
}
