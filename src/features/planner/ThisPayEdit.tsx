import { useId, useState, type ReactNode } from 'react';
import { amountError, centsToInput, parseMoney } from '../../core/money';
import type { Cents } from '../../core/types';
import { Icon } from '../../ui/Icon';
import { NumberInput } from '../../ui/NumberInput';
import { useUnsaved } from '../../ui/unsaved';

/**
 * Typing an account's amount for this pay only (a payday card's pop-up, "What's different this pay"): Save or Enter,
 * Cancel or Escape (which stops there, so the pop-up stays open). A mistake stays in the box and says why.
 * `children`: more buttons, after Save.
 */
export function ThisPayEdit({ name, amount, onSave, onCancel, children }: {
  name: string;
  amount: Cents;
  onSave: (amount: Cents) => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const [text, setText] = useState(centsToInput(amount));
  const [err, setErr] = useState('');
  useUnsaved(text);
  const errId = useId();
  const save = () => {
    const c = parseMoney(text);
    const problem = amountError(c, true);
    if (problem || c === null) { setErr(problem); return; }
    onSave(c);
  };
  return (
    <div className="stack gap-4">
      <div className="row nowrap gap-6">
        <NumberInput autoFocus aria-label={`${name} this pay`}
          aria-invalid={err ? true : undefined} aria-describedby={err ? errId : undefined}
          value={text} style={{ flex: '1 1 0', minWidth: 0, maxWidth: 130, fontWeight: 600 }}
          onChange={(e) => { setText(e.target.value); setErr(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }} />
        <button type="button" className="btn small primary" onClick={save}>Save</button>
        {children}
        <button type="button" className="icon-btn mini plain" aria-label="Cancel" onClick={onCancel}><Icon name="x" size={16} /></button>
      </div>
      {err && <span id={errId} className="error small" role="alert">{err}</span>}
    </div>
  );
}
