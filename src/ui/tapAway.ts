import { useEffect, type RefObject } from 'react';

/** On a phone a tip stays when you lift your finger, until you tap somewhere else: then it's `close`d, while it's `open`. */
export function useTapAway(ref: RefObject<Element | null>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  });
}
