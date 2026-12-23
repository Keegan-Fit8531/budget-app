import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { NumberInput } from './NumberInput';

/**
 * A text box that holds what's typed and hands it over once: on leaving the box, on Enter, or when it goes
 * (a pop-up closing). For a value whose every change is slow to save (one change re-balances a whole budget,
 * over a second each on a phone), so typing stays instant. Escape puts back what was there.
 * `check` says what's wrong with what's typed ('' when it's fine). Then nothing is handed over: the text stays,
 * the box is marked and the reason shows under it, so a mistyped amount is never quietly put back.
 * Put it in a `label.field` (or another column), so the reason sits under the box. `number`: what's typed is a number (`NumberInput`).
 */
export function DraftInput({ value, onCommit, check, number, onBlur, onKeyDown, ...rest }: {
  value: string; onCommit: (v: string) => void; check?: (v: string) => string; number?: boolean;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const errId = useId();
  const pending = useRef({ draft, value, onCommit, check });
  pending.current = { draft, value, onCommit, check };
  const commit = () => {
    if (draft === null || draft === value) { setDraft(null); setErr(''); return; }
    const problem = check?.(draft) ?? '';
    if (problem) { setErr(problem); return; }
    onCommit(draft); setDraft(null); setErr('');
  };
  // Typed, then the box went before it was left (the pop-up closed): keep it all the same, unless it fails the check.
  useEffect(() => () => { const p = pending.current; if (p.draft !== null && p.draft !== p.value && !p.check?.(p.draft)) p.onCommit(p.draft); }, []);
  const Box = number ? NumberInput : 'input';
  return (
    <>
      <Box {...rest} value={draft ?? value} aria-invalid={err ? true : undefined} aria-describedby={err ? errId : rest['aria-describedby']}
        onChange={(e: ChangeEvent<HTMLInputElement>) => { setDraft(e.target.value); setErr(''); }}
        onBlur={(e: FocusEvent<HTMLInputElement>) => { commit(); onBlur?.(e); }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape' && draft !== null) { e.stopPropagation(); setDraft(null); setErr(''); } onKeyDown?.(e); }} />
      {err && <span id={errId} className="error small" role="alert">{err}</span>}
    </>
  );
}
