import { useEffect } from 'react';
import { getSessionController, type SessionPersistence } from '../contexts/session-persistence';
/**
 * Attaches the controller's `storage`, `pagehide`, `visibilitychange` and `pageshow` handlers to
 * the browser window for as long as the caller is mounted (design §7.1, §7.10; OD-22).
 *
 * Normal sessions with a controller only: a locked session or a missing controller attaches
 * nothing (40.11). The effect returns the controller's cleanup, so StrictMode's mount, cleanup,
 * mount leaves exactly one active set.
 *
 * @param session - `SessionPersistence`, or `null` when the session has no controller (21.7)
 */
export function usePersistenceWindowListeners(session: SessionPersistence | null): void {
  const controller = getSessionController(session);
  useEffect(() => {
    if (controller === null) return undefined;
    return controller.attachWindowListeners(window);
  }, [controller]);
}
