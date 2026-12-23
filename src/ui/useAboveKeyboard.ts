import { useEffect, type RefObject } from 'react';

/** What brings the keyboard up. */
const TYPED = 'input:not([type="checkbox"]):not([type="date"]), textarea';

/**
 * Keeps a pop-up in the part of the screen the keyboard leaves. An iPhone lays its keyboard over the page and the page
 * never gets shorter, so a pop-up's Save was behind it. What's hidden goes on the backdrop (`--under` at the bottom,
 * `--over` at the top, once the phone slides the page up; popups.css leaves both clear), and the box being typed in is
 * brought back above the pop-up's buttons.
 */
export function useAboveKeyboard(panel: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const el = panel.current, back = el?.parentElement, seen = window.visualViewport;
    if (!on || !el || !back || !seen) return;
    let up = false;
    const show = () => { const box = document.activeElement; if (up && box?.matches(TYPED) && el.contains(box)) box.scrollIntoView({ block: 'nearest' }); };
    const fit = () => {
      const { top, bottom } = back.getBoundingClientRect(), under = bottom - seen.offsetTop - seen.height;
      // Zoomed in with two fingers, only part of the page shows, and that's meant.
      up = under > 1 && seen.scale < 1.01;
      back.style.setProperty('--under', up ? `${Math.round(under)}px` : '0px');
      back.style.setProperty('--over', up ? `${Math.max(0, Math.round(seen.offsetTop - top))}px` : '0px');
    };
    const opened = () => { fit(); show(); };
    opened();
    seen.addEventListener('resize', opened);
    seen.addEventListener('scroll', fit);
    el.addEventListener('focusin', show);
    return () => { seen.removeEventListener('resize', opened); seen.removeEventListener('scroll', fit); el.removeEventListener('focusin', show); };
  }, [panel, on]);
}
