import { useMemo, useRef } from 'react';

export interface SubmitGuard {
  /** True when a successful submit was already made against this exact state reference. */
  isRepeat(stateRef: object): boolean;
  /** Records a successful submit made against `stateRef`. */
  remember(stateRef: object): void;
}

/**
 * Double-submit protection local to one service hook (design §10.5, Requirement 1.8; no global
 * lock). A successful dispatch always replaces the state slice it was made against, so a second
 * call that still sees the same slice reference was made before the first result was rendered
 * and is a repeat. Once the new state is committed, the reference differs and a deliberate new
 * submit goes through. A failed validation records nothing, so the user can fix and resubmit.
 */
export function useSubmitGuard(): SubmitGuard {
  const lastSubmittedAgainst = useRef<object | null>(null);
  return useMemo(
    () => ({
      isRepeat: (stateRef) => lastSubmittedAgainst.current === stateRef,
      remember: (stateRef) => {
        lastSubmittedAgainst.current = stateRef;
      },
    }),
    []
  );
}
