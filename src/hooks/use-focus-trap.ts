import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// Open traps, innermost last. Only the innermost trap reacts to the keyboard, so nested dialogs
// behave correctly.
const trapStack: HTMLElement[] = [];

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.closest('[hidden]') === null
  );
}

export interface FocusTrapOptions {
  /** Element that receives focus on mount; defaults to the first focusable element. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Called when Escape is pressed inside the innermost open trap. */
  onEscape: () => void;
}

/**
 * Moves focus into `containerRef` on mount, wraps Tab and Shift+Tab inside it, and reports Escape
 * (33.5). The container needs `tabIndex={-1}` so it can take focus when it has no focusable child.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  { initialFocusRef, onEscape }: FocusTrapOptions
): void {
  const onEscapeRef = useRef(onEscape);
  useLayoutEffect(() => {
    onEscapeRef.current = onEscape;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    trapStack.push(container);
    const initial = initialFocusRef?.current ?? getFocusable(container)[0] ?? container;
    initial.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (trapStack[trapStack.length - 1] !== container) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const focusable = getFocusable(container);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        container.focus();
        return;
      }
      const active = document.activeElement;
      if (!container.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const index = trapStack.lastIndexOf(container);
      if (index !== -1) {
        trapStack.splice(index, 1);
      }
    };
  }, [containerRef, initialFocusRef]);
}
