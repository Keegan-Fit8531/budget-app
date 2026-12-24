import { useRef, useState } from 'react';
import { tone } from '../core/colors';
import { cash } from '../core/money';
import type { Slice } from './BarList';
import { Dot } from './components';
import { useTapAway } from './tapAway';

/**
 * A ring split into shares, with a word or two in its middle (`big` over `small`). Tap a share (or point at it) and the others fade
 * while a tip says what it is, its part of the whole and the amount. With nothing in its middle, for one with its key beside it, only
 * its part of the whole shows, there: a tip would cover the key. A tap elsewhere puts it back.
 */
export function Donut({ slices, size = 96, big, small }: { slices: Slice[]; size?: number; big?: string; small?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState<number>();
  const shown = slices.filter((s) => s.value > 0), total = shown.reduce((t, s) => t + s.value, 0);
  const pct = (s: Slice) => `${Math.round((s.value / total) * 100)}%`;
  const width = size * 0.16, r = (size - width) / 2, round = 2 * Math.PI * r;
  const ring = { cx: size / 2, cy: size / 2, r, fill: 'none', strokeWidth: width };

  useTapAway(ref, on !== undefined, () => setOn(undefined));

  /** The share under a finger, by its angle: just inside or outside the ring is near enough. None in the middle. */
  const pick = (e: { clientX: number; clientY: number }) => {
    const box = ref.current!.getBoundingClientRect(), x = e.clientX - box.left - size / 2, y = e.clientY - box.top - size / 2;
    if (Math.hypot(x, y) < size / 5) return setOn(undefined);
    let left = ((Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1) * total; // round from the top, clockwise
    const i = shown.findIndex((s) => (left -= s.value) < 0);
    setOn(i < 0 ? undefined : i);
  };

  const s = on === undefined ? undefined : shown[on];
  return (
    <div ref={ref} className="ring" style={{ width: size, height: size }} role="img" aria-label={shown.map((x) => `${x.label} ${pct(x)}`).join(', ') || 'Nothing in it yet'}
      onClick={pick} onPointerMove={(e) => { if (e.pointerType === 'mouse') pick(e); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOn(undefined); }}>
      <svg width={size} height={size} aria-hidden="true">
        {!shown.length && <circle {...ring} stroke="var(--soft)" />}
        {shown.map((x, i) => {
          const before = shown.slice(0, i).reduce((t, y) => t + y.value, 0) / total, long = (x.value / total) * round;
          // (A hair's gap between neighbours, so two of a like colour never run together.)
          return <circle key={i} {...ring} stroke={tone(x.color)} opacity={on === undefined || on === i ? 1 : 0.35} transform={`rotate(${before * 360 - 90} ${size / 2} ${size / 2})`}
            strokeDasharray={shown.length > 1 ? `${Math.max(1, long - 1.5)} ${round}` : undefined} />;
        })}
      </svg>
      <div className="ring-in"><b className="h3">{small ? big : s && pct(s)}</b>{small && <span className="xs muted">{small}</span>}</div>
      {s && small && <span role="tooltip" className="pop ring-tip"><Dot color={s.color} small /> {s.label} · {pct(s)} <b className="num">{cash(s.value, { whole: true })}</b></span>}
    </div>
  );
}
