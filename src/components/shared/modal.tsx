import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

import { useFocusTrap } from '@/hooks/use-focus-trap';
import { useReturnFocus } from '@/hooks/use-return-focus';

const APP_ROOT_ID = 'app-root';
const MODAL_ROOT_ID = 'modal-root';

// Reference count per inerted element so nested modals and StrictMode's mount/unmount/mount cycle
// restore the element's original state exactly once.
const inertHolds = new Map<HTMLElement, { count: number; wasInert: boolean }>();

function holdInert(element: HTMLElement): () => void {
  const hold = inertHolds.get(element) ?? { count: 0, wasInert: element.hasAttribute('inert') };
  hold.count += 1;
  inertHolds.set(element, hold);
  element.setAttribute('inert', '');
  return () => {
    hold.count -= 1;
    if (hold.count === 0) {
      inertHolds.delete(element);
      if (!hold.wasInert) {
        element.removeAttribute('inert');
      }
    }
  };
}

export interface ModalProps {
  /** Visible heading; it is also the dialog's accessible name (33.5). */
  title: string;
  /** Called for Escape; must have the same effect as the dialog's Cancel control. */
  onCancel: () => void;
  /** Element to focus on open; defaults to the first focusable element in the dialog. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Id of an element inside the dialog that describes it (optional). */
  describedById?: string;
  children: ReactNode;
}

/**
 * Modal dialog. It is open while mounted: render it conditionally. It renders into
 * `#modal-root` (design §8.3), a sibling of `#app-root`, or into `document.body` when that element
 * does not exist (isolated rendering). It makes `#app-root` inert, traps Tab, cancels on Escape and returns focus to the
 * opener (or a fallback if the opener is gone) on unmount (33.5, 33.12, DP-22).
 */
export function Modal(props: ModalProps) {
  // When the modal renders in the same commit as the page that contains `#modal-root`, the element
  // does not exist yet at render time. A hidden placeholder is rendered until its ref callback runs
  // (during commit, after the shell's DOM exists, before paint). The callback resolves the target,
  // and the dialog then mounts once, so focus, the trap and the opener capture start in the final
  // container and nothing moves between containers.
  const [target, setTarget] = useState<HTMLElement | null>(() =>
    document.getElementById(MODAL_ROOT_ID)
  );
  const resolveTarget = useCallback((placeholder: HTMLElement | null) => {
    if (placeholder !== null) {
      setTarget(document.getElementById(MODAL_ROOT_ID) ?? document.body);
    }
  }, []);

  if (target === null) {
    return <span ref={resolveTarget} hidden />;
  }
  return createPortal(<ModalDialog {...props} />, target);
}

function ModalDialog({ title, onCancel, initialFocusRef, describedById, children }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useReturnFocus();
  useEffect(() => {
    const appRoot = document.getElementById(APP_ROOT_ID);
    if (appRoot === null) {
      console.error('[PlugWise]', `Modal: #${APP_ROOT_ID} not found; background is not inert`);
      return;
    }
    return holdInert(appRoot);
  }, []);
  useFocusTrap(dialogRef, { initialFocusRef, onEscape: onCancel });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedById}
        tabIndex={-1}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-surface-1 p-6 text-ink"
      >
        <h2 id={titleId} className="mb-4 text-xl font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
