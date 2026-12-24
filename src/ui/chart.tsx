import { useEffect, useRef, useState, type ReactNode, type SVGProps } from 'react';
import { cash } from '../core/money';
import { useTapAway } from './tapAway';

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

/**
 * Reading a chart a point at a time: the one nearest a tap (it stays, until a tap somewhere else), the mouse or a finger drawn across
 * it, or stepped to with the arrow keys from `start`. `xs`: how far across each point is. Returns the one being read, and what the
 * `<svg>` needs for it.
 */
export function useReading(xs: number[], start = -1): [number | null, SVGProps<SVGSVGElement>] {
  const ref = useRef<SVGSVGElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const at = picked !== null && picked < xs.length ? picked : null; // it may be gone: a shorter range, or another goal
  const hide = () => setPicked(null);
  const nearest = (e: { clientX: number }) => {
    const x = e.clientX - ref.current!.getBoundingClientRect().left;
    setPicked(xs.reduce((best, to, i) => (Math.abs(to - x) < Math.abs(xs[best] - x) ? i : best), 0));
  };
  useTapAway(ref, at !== null, hide);
  return [at, {
    ref, role: 'img', tabIndex: 0, style: { display: 'block', touchAction: 'pan-y', outline: 'none' },
    onClick: nearest, onPointerMove: nearest, onBlur: hide,
    onPointerLeave: (e) => { if (e.pointerType === 'mouse') hide(); },
    onPointerCancel: hide, // the finger was scrolling the page
    onKeyDown: (e) => {
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!by) return;
      setPicked(Math.max(0, Math.min(xs.length - 1, (at ?? start) + by)));
      e.preventDefault();
    },
  }];
}

/** What the point being read says, beside it: on its right, or on its left when there's no room there. */
export function ChartTip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const wide = 208, left = x + 12 + wide <= width ? x + 12 : Math.max(0, x - 12 - wide);
  return <div role="status" className="pop-card" style={{ position: 'absolute', top: 8, left, width: wide }}>{children}</div>;
}

/**
 * The amounts marked up an axis that takes in `min` (under $0 when something's short) and `max`: round steps, $0 among them, the
 * smallest that fit in `rows` (one more when some are under $0), so the chart fills its space. $0 to $1,000 with nothing to show.
 */
export function axisSteps(min: number, max: number, rows = 4): number[] {
  const under = Math.max(0, -min), over = Math.max(0, max) || (under ? 0 : 100000);
  const pow = 10 ** Math.floor(Math.log10(Math.max(under, over)));
  const count = (v: number, step: number) => Math.ceil(v / step - 1e-9);
  const step = pow * ([0.25, 0.5, 1, 2, 2.5, 5].find((m) => count(over, m * pow) + count(under, m * pow) <= rows + (under ? 1 : 0)) ?? 10);
  const from = -count(under, step), to = count(over, step);
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step);
}

/** Where an amount sits between `top` and `bottom` on the axis with these steps. */
export function axisY(steps: number[], top: number, bottom: number): (v: number) => number {
  const from = steps[0], to = steps[steps.length - 1];
  return (v) => bottom - ((v - from) / (to - from)) * (bottom - top);
}

/** Which of `count` points `step` apart have their date under them: the first, the last, and those between with `room` to spare. */
export function labelled(count: number, step: number, room: number): number[] {
  const out: number[] = [], last = count - 1, every = Math.max(1, Math.ceil(room / step));
  for (let i = 0; i < last; i += every) out.push(i);
  if (out.length > 1 && (last - out[out.length - 1]) * step < room) out.pop();
  return [...out, last];
}

/** A line through `points` as its stretches over $0 and `under` it, each with the space between it and $0 (`area`). */
export function stretches(points: { x: number; v: number }[], y: (v: number) => number): { under: boolean; line: string; area: string }[] {
  const out: { under: boolean; at: { x: number; v: number }[] }[] = [];
  for (const p of points) {
    const now = out[out.length - 1], was = now?.at[now.at.length - 1];
    const under = p.v < 0 || (p.v === 0 && !!now?.under);
    if (!now) out.push({ under, at: [p] });
    else if (now.under === under) now.at.push(p);
    else {
      const zero = { x: was.x + ((p.x - was.x) * was.v) / (was.v - p.v), v: 0 };
      now.at.push(zero);
      out.push({ under, at: [zero, p] });
    }
  }
  return out.map(({ under, at }) => {
    const line = `M${at.map((p) => `${p.x.toFixed(1)},${y(p.v).toFixed(1)}`).join('L')}`;
    return { under, line, area: `${line}V${y(0).toFixed(1)}H${at[0].x.toFixed(1)}Z` };
  });
}

/** An axis figure, short: "$1,500", "$12.5K" from $10,000, "−$300". */
export function axisMoney(c: number): string {
  const d = Math.abs(c) / 100;
  const s = d >= 10000 ? `$${Math.round(d / 100) / 10}K` : `$${d.toLocaleString('en-NZ', { maximumFractionDigits: 0 })}`;
  return c < 0 ? `−${s}` : s;
}

/** The lines across a chart, each with its amount on the left (`at`: from `axisSteps`). */
export function GridLines({ at, y, left, width }: { at: number[]; y: (v: number) => number; left: number; width: number }) {
  return at.map((v) => (
    <g key={v}>
      <line x1={left} x2={left + width} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
      <text x={left - 8} y={y(v) + 4} textAnchor="end" className="xs muted">{axisMoney(v)}</text>
    </g>
  ));
}

/** A column from `base` to its rounded `end`, up or down, centred on `x`. */
export function columnPath(x: number, width: number, end: number, base: number): string {
  const r = Math.min(4, width / 2, Math.abs(base - end)), x0 = x - width / 2, turn = end > base ? end - r : end + r;
  return `M${x0},${base}V${turn}Q${x0},${end} ${x0 + r},${end}H${x0 + width - r}Q${x0 + width},${end} ${x0 + width},${turn}V${base}Z`;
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
