import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Keeps the newest value of a render in a ref, so a stable callback can read current state
 * without being re-created (design §6: "stable functions over `dispatch` and current state refs").
 * The ref is updated after commit, so a call made before the next commit still sees the previous
 * render's value; `useSubmitGuard` relies on that to spot repeated submissions.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
