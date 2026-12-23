import type { ReactNode } from 'react';
import { Place, useKept } from './kept';

// ---------------------------------------------------------------------------------------------
// A card's lists under Details, one at a time in tabs instead of seven stacked up. Each is laid out with List.tsx.
// ---------------------------------------------------------------------------------------------

export interface DetailTab { id: string; label: string; content: ReactNode }

/**
 * A card's lists under Details, one at a time: a tab for each that has something in it (`content` null or
 * false leaves it out). One tab shows its list with no tabs above it.
 */
export function DetailTabs({ name, tabs }: { name: string; tabs: (DetailTab | null | false | undefined)[] }) {
  const shown = tabs.filter((t): t is DetailTab => !!t && !!t.content);
  const [pick, setPick] = useKept<string | null>('tab', null);
  const tab = shown.find((t) => t.id === pick) ?? shown[0];
  if (!tab) return null;
  return (
    <div className="detail-tabs stack gap-12">
      {shown.length > 1 && (
        <div className="seg fill" role="tablist" aria-label={`${name}: more`}>
          {shown.map((t) => <button key={t.id} role="tab" aria-selected={tab.id === t.id} onClick={() => setPick(t.id)}>{t.label}</button>)}
        </div>
      )}
      <div role={shown.length > 1 ? 'tabpanel' : undefined} className="stack gap-12"><Place key={tab.id} name={tab.id}>{tab.content}</Place></div>
    </div>
  );
}
