import { useEffect, useRef, useState } from 'react';
import { PALETTE, PALETTE_LABELS, sameColor, tone } from '../core/colors';
import { Chevron, Dot } from './components';

/**
 * Pick a colour from the palette: a button showing the current one, opening the swatches. A click outside
 * or Escape closes them; Escape stops there, so it doesn't close the pop-up they're in as well.
 */
export function ColorPicker({ value, onChange, label = 'Colour' }: { value: string; onChange: (hex: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const i = PALETTE.findIndex((c) => sameColor(c, value));
  return (
    <div className="field" ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <span>{label}</span>
      <button type="button" className="swatch-btn" aria-expanded={open} aria-label={`${label}: ${i >= 0 ? PALETTE_LABELS[i] : 'custom'}. Change`} onClick={() => setOpen(!open)}>
        <Dot color={value} />
        <span className="grow" style={{ color: 'var(--ink)', fontSize: 'var(--fs-md)' }}>{i >= 0 ? PALETTE_LABELS[i] : 'Custom'}</span>
        <Chevron size={16} />
      </button>
      {open && (
        <div className="swatches" role="group" aria-label={`${label} choices`}>
          {PALETTE.map((c, n) => (
            <button key={c} type="button" className="swatch" title={PALETTE_LABELS[n]} aria-label={PALETTE_LABELS[n]} aria-pressed={n === i}
              style={{ background: tone(c) }} onClick={() => { onChange(c); setOpen(false); }} />
          ))}
        </div>
      )}
    </div>
  );
}
