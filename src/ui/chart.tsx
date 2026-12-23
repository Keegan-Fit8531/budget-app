import { useEffect, useRef, useState } from 'react';
import { cash } from '../core/money';

// ---------------------------------------------------------------------------------------------
// What the drawn charts share (Balance over time, Savings projection, KiwiSaver's value): a line above,
// columns below, and an upright line through both at the point being read.
// ---------------------------------------------------------------------------------------------

/** The box a chart is drawn in, and how wide it is as the page changes size: `[ref, width]`. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** The top of an axis that shows amounts up to `v`: round at each quarter of it ($1,000 with nothing to show). */
export function niceMax(v: number): number {
  if (v <= 0) return 100000;
  const dollars = v / 100;
  const pow = 10 ** Math.floor(Math.log10(dollars));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * pow * 4 >= dollars) ?? 10;
  return step * pow * 4 * 100;
}

/** An axis figure, short: "$1,500", "$12K" from $10,000, "−$300". */
export function axisMoney(c: number): string {
  const d = Math.abs(c) / 100;
  const s = d >= 10000 ? `$${Math.round(d / 1000)}K` : `$${d.toLocaleString('en-NZ', { maximumFractionDigits: 0 })}`;
  return c < 0 ? `−${s}` : s;
}

/** The lines across a chart, each with its amount on the left. `at`: how far up `max` each one is (0.5: half way). */
export function GridLines({ at, max, y, left, width }: { at: number[]; max: number; y: (v: number) => number; left: number; width: number }) {
  return at.map((t) => (
    <g key={t}>
      <line x1={left} x2={left + width} y1={y(max * t)} y2={y(max * t)} stroke="var(--line)" strokeWidth="1" />
      <text x={left - 8} y={y(max * t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{axisMoney(max * t)}</text>
    </g>
  ));
}

/** A column with a rounded top, centred on `x`. */
export function columnPath(x: number, width: number, top: number, bottom: number): string {
  const r = Math.min(4, bottom - top), x0 = x - width / 2;
  return `M${x0},${bottom}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + width - r}Q${x0 + width},${top} ${x0 + width},${top + r}V${bottom}Z`;
}

/** The upright line through each part of the chart (`[from, to]`) at the point being read. */
export function Crosshair({ x, parts }: { x: number; parts: [number, number][] }) {
  return parts.map(([y1, y2]) => <line key={y1} x1={x} x2={x} y1={y1} y2={y2} stroke="var(--ink)" strokeWidth="1" opacity="0.35" />);
}

/** A row of what the point being read says: its mark (a line, dashed, or a column), the amount and what it is. */
export function TipRow({ color, value, label, dashed, bar }: { color: string; value: number; label: string; dashed?: boolean; bar?: boolean }) {
  return (
    <span className="row gap-8">
      <svg width="14" height="10" aria-hidden="true">
        {bar ? <rect y="1" width="10" height="8" rx="2" fill={color} opacity="0.7" />
          : <line x1="0" y1="5" x2="14" y2="5" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '4 3' : undefined} strokeLinecap="round" />}
      </svg>
      <b>{cash(value)}</b><span className="muted">{label}</span>
    </span>
  );
}
