import { useEffect, type RefObject } from 'react';
const MODAL_ROOT_SELECTOR = '#modal-root';
/**
 * Keeps a newly focused control clear of the fixed compact bar (33.4). Chromium applies
 * `html { scroll-padding-bottom }` to its focus scroll; WebKit and Firefox can leave the control
 * partly behind the bar (browser matrix OI-6, OI-4), although their `scrollIntoView` honours the
 * padding. One animation frame after `focusin`, when the browser's own focus scroll has applied, a
 * control that is still behind the bar and fits above it is scrolled with
 * `scrollIntoView({ block: 'nearest', inline: 'nearest' })`. Where the browser already cleared it
 * (Chromium) nothing happens. No smooth scrolling is requested.
 *
 * Does nothing while the bar is hidden (md and up: zero height), for focus inside the bar, for
 * controls taller than the space above the bar, when focus has moved on within the frame, and for
 * dialogs (`#modal-root`), which are fixed above the bar and are not moved by page scrolling.
 */
export function useKeepFocusClearOfCompactNav(navRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let frameId: number | null = null;
    const cancelPending = (): void => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
    };
    const handleFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      const nav = navRef.current;
      if (nav === null || !(target instanceof Element) || nav.contains(target)) {
        return;
      }
      if (target.closest(MODAL_ROOT_SELECTOR) !== null) {
        return;
      }
      cancelPending();
      frameId = requestAnimationFrame(() => {
        frameId = null;
        const navRect = nav.getBoundingClientRect();
        if (navRect.height <= 0 || document.activeElement !== target) {
          return;
        }
        const rect = target.getBoundingClientRect();
        // Only the bar is handled. A control above the viewport is left alone: the browser reveals
        // it itself, and a page scrolled by a script within the frame must not be pulled back.
        if (rect.bottom > navRect.top && rect.height <= navRect.top) {
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
    };
    document.addEventListener('focusin', handleFocusIn);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      cancelPending();
    };
  }, [navRef]);
}
