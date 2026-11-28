import type { PersistenceController } from '@/services/persistence-controller';

/**
 * What the provider and the UI see of persistence (design §7.1, §7.11; D-22, 21.11).
 *
 * A locked session has no controller, so nothing can reach schedule, flush, loadLatest or
 * replaceSavedDataWithThisTab. This mode is separate from `AppState.persistence`, which is what
 * the UI reads through `useSessionLocked`.
 */
export type SessionPersistence =
  | { readonly mode: 'normal'; readonly controller: PersistenceController }
  | { readonly mode: 'locked' };

/**
 * The controller of a normal session. `null` for a locked session, and for a normal session that
 * has no controller (storage inaccessible, 21.7): nothing can be scheduled or listened for.
 */
export function getSessionController(
  session: SessionPersistence | null
): PersistenceController | null {
  return session?.mode === 'normal' ? session.controller : null;
}
