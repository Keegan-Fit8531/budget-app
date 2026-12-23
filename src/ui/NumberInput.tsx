import { useRef, type ComponentProps } from 'react';

/**
 * The one box for typing a number: an amount, a rate, or (`whole`) a day of the month. Coming into it picks out what's
 * there, so what you type takes its place (90.00, then 150, is 150 and not 90.00150). Once you're in it, a tap puts the
 * cursor where you tapped, to fix one digit.
 */
export function NumberInput({ whole, onFocus, onClick, onChange, ...rest }: Omit<ComponentProps<'input'>, 'type' | 'inputMode'> & { whole?: boolean }) {
  // Just come into, with nothing typed yet.
  const fresh = useRef(false);
  // An iPhone puts the cursor where the finger landed a moment after the box gets focus, so the amount is picked out again then.
  const pick = (el: HTMLInputElement) => { if (fresh.current && el.selectionStart === el.selectionEnd) el.setSelectionRange(0, el.value.length); };
  return (
    <input {...rest} inputMode={whole ? 'numeric' : 'decimal'}
      onFocus={(e) => { const el = e.currentTarget; fresh.current = true; el.select(); setTimeout(() => pick(el)); onFocus?.(e); }}
      onClick={(e) => { const el = e.currentTarget; pick(el); setTimeout(() => { pick(el); fresh.current = false; }); onClick?.(e); }}
      onChange={(e) => { fresh.current = false; onChange?.(e); }} />
  );
}
