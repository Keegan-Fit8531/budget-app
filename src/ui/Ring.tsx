import type { ReactNode } from 'react';

/**
 * One share of a whole as a ring (0 to 1): a full track, an arc for the share from the top, and a label in
 * the middle. Colours are passed in as tokens (`var(--…)`), so it reads on any ground.
 */
export function Ring({ value, size = 88, stroke = 8, color, track, label, children }: {
  value: number; size?: number; stroke?: number; color: string; track: string; label: string; children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(1, value));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {share > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={`${c * share} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      {children && <div className="ring-in">{children}</div>}
    </div>
  );
}
