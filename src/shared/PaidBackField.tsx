import { cash, parseMoney } from '../core/money';
import type { Cents, PaidBack } from '../core/types';
import { Disclosure } from '../ui/components';
import { Icon } from '../ui/Icon';
import { NumberInput } from '../ui/NumberInput';

/** A person's line as it's being typed: name and amount as text. */
export interface PaidBackDraft { who: string; amount: string }

export const toDrafts = (list: PaidBack[] = []): PaidBackDraft[] => list.map((p) => ({ who: p.who, amount: (p.amount / 100).toFixed(2) }));

/**
 * The typed lines as saved (blank lines dropped), or why they can't be saved. Together they must be less than
 * the bill (`total`): the rest is your share.
 */
export function fromDrafts(drafts: PaidBackDraft[], total: Cents): PaidBack[] | string {
  const out: PaidBack[] = [];
  for (const d of drafts) {
    if (!d.who.trim() && !d.amount.trim()) continue;
    if (!d.who.trim()) return 'Enter who pays back each amount.';
    const amount = parseMoney(d.amount);
    if (amount === null || amount <= 0) return `Enter what ${d.who.trim()} pays back, above $0.`;
    out.push({ who: d.who.trim(), amount });
  }
  if (out.reduce((t, p) => t + p.amount, 0) >= total) return 'What others pay back is the whole bill or more: enter the whole bill as the amount.';
  return out;
}

/**
 * Who pays you back part of a shared cost each time (a flatmate's plan on a shared phone bill): the amount is the whole
 * bill, and their money counts as coming into the account for it (`engine/paidBack.ts`). Used by `ItemModal.tsx`.
 * `open`: starts open, the first name box ready to type in (the bill check's "Yes, it's shared").
 */
export function PaidBackField({ drafts, onChange, total, open }: { drafts: PaidBackDraft[]; onChange: (next: PaidBackDraft[]) => void; total: Cents | null; open?: boolean }) {
  const set = (i: number, d: Partial<PaidBackDraft>) => onChange(drafts.map((x, j) => (j === i ? { ...x, ...d } : x)));
  const back = drafts.reduce((t, d) => t + (parseMoney(d.amount) ?? 0), 0);
  return (
    <Disclosure title="Others pay back part of it" meta={drafts.filter((d) => d.who.trim()).length || undefined} defaultOpen={open}>
      <div className="stack gap-8">
        <p className="small muted">For a shared bill you pay in full, like a phone bill with others’ plans on it. Their money counts as coming into this account for it, so payday sends only your share and their money isn’t spare. Name each person as the bank shows their payment, so two paying the same amount are told apart.</p>
        {drafts.map((d, i) => (
          <div key={i} className="row gap-8 nowrap">
            <input aria-label="Who" className="grow" value={d.who} placeholder="Name" autoFocus={open && i === 0 && !d.who} onChange={(e) => set(i, { who: e.target.value })} />
            <NumberInput aria-label={`What ${d.who || 'they'} pay back`} style={{ width: 96 }} value={d.amount} placeholder="0.00" onChange={(e) => set(i, { amount: e.target.value })} />
            <button className="icon-btn" aria-label={`Remove ${d.who || 'this line'}`} onClick={() => onChange(drafts.filter((_, j) => j !== i))}><Icon name="x" /></button>
          </div>
        ))}
        {total !== null && back > 0 && back < total && <p className="small muted">Your share: <b>{cash(total - back)}</b> of {cash(total)}.</p>}
        <div className="row gap-8">
          <button className="btn small" onClick={() => onChange([...drafts, { who: '', amount: '' }])}><Icon name="plus" size={14} /> Add someone</button>
        </div>
      </div>
    </Disclosure>
  );
}
