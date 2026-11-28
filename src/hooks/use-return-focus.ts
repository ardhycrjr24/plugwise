import { useLayoutEffect, useRef } from 'react';

const FALLBACK_SELECTORS = ['main#main-content', 'h1'] as const;

function focusElement(element: HTMLElement): boolean {
  // Headings and landmarks are not focusable by default; -1 makes them programmatically focusable
  // without adding them to the Tab order.
  if (!element.hasAttribute('tabindex') && !element.matches('a[href], button, input, select')) {
    element.setAttribute('tabindex', '-1');
  }
  element.focus();
  return document.activeElement === element;
}

/**
 * Remembers the element that had focus when the calling component mounted and returns focus to it
 * when the component unmounts (33.5). If that element no longer exists (for example the Edit
 * button of a deleted row, 33.12), focus moves to `main#main-content`, then to the page `h1`, so
 * focus never stays on `body` or on a removed element.
 *
 * Restoring is deferred to a microtask so the commit that closed the dialog (and any row removed in
 * the same commit) has finished, and so the background `inert` state has been cleared.
 */
export function useReturnFocus(): void {
  // `undefined` means "not captured yet"; kept in refs so StrictMode's mount, unmount, mount probe
  // neither re-captures a focus that has already moved into the dialog nor steals it back.
  const openerRef = useRef<HTMLElement | null | undefined>(undefined);
  const isMountedRef = useRef(false);

  useLayoutEffect(() => {
    if (openerRef.current === undefined) {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      queueMicrotask(() => {
        if (isMountedRef.current) {
          return;
        }
        const opener = openerRef.current;
        if (opener?.isConnected === true && focusElement(opener)) {
          return;
        }
        for (const selector of FALLBACK_SELECTORS) {
          const fallback = document.querySelector<HTMLElement>(selector);
          if (fallback !== null && focusElement(fallback)) {
            return;
          }
        }
      });
    };
  }, []);
}
