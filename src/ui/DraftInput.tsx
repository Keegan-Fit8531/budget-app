import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';

/**
 * A text box that holds what's typed and hands it over once: on leaving the box, on Enter, or when it goes
 * (a pop-up closing). For a value whose every change is slow to save (one change re-balances a whole budget,
 * over a second each on a phone), so typing stays instant. Escape puts back what was there.
 */
export function DraftInput({ value, onCommit, onBlur, onKeyDown, ...rest }: { value: string; onCommit: (v: string) => void }
  & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<{ draft: string | null; value: string; onCommit: (v: string) => void }>({ draft: null, value, onCommit });
  pending.current = { draft, value, onCommit };
  const commit = () => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null); };
  // Typed, then the box went before it was left (the pop-up closed): keep it all the same.
  useEffect(() => () => { const p = pending.current; if (p.draft !== null && p.draft !== p.value) p.onCommit(p.draft); }, []);
  return (
    <input {...rest} value={draft ?? value} onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => { commit(); onBlur?.(e); }}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape' && draft !== null) { e.stopPropagation(); setDraft(null); } onKeyDown?.(e); }} />
  );
}
