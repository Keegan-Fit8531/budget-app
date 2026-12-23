import type { ReactNode } from 'react';
import { Modal } from './components';

/**
 * A pop-up with a tab for each thing to change (an account's Balance, One-off cost and Payday split). One size for
 * every tab, and pinned to the top, so switching tabs doesn't move or resize it. `children` draws the tab that's
 * open, given the function that closes the pop-up.
 */
export function TabsModal<T extends string>({ title, width, tabs, tab, onTab, onClose, children }: {
  title: string; width: number; tabs: { id: T; label: string }[]; tab: T; onTab: (t: T) => void; onClose: () => void; children: (close: () => void) => ReactNode;
}) {
  return (
    <Modal title={title} width={width} className="pinned" onClose={onClose}>
      {(close) => (
        <>
          <div className="modal-tabs">
            <div className="seg fill" role="tablist" aria-label={`${title}: what to change`}>
              {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => onTab(t.id)}>{t.label}</button>)}
            </div>
          </div>
          <div role="tabpanel" className="stack gap-16">{children(close)}</div>
        </>
      )}
    </Modal>
  );
}
