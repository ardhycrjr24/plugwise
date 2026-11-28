import { useContext, useMemo } from 'react';
import type { PersistenceController, ReplaceOutcome } from '@/services/persistence-controller';
import { PersistenceStateContext } from '../contexts/app-contexts';
import type { PersistenceStatusStore } from '../contexts/persistence-status';
import { useLatest } from './use-latest';
import { usePersistenceStatus } from './use-persistence-status';
import { useSessionLocked } from './use-session-locked';
import { useSubmitGuard } from './use-submit-guard';

/** Result of a confirmed replace (re-exported so components need not import `services`). */
export type { ReplaceOutcome };

/** What the cross-tab conflict controls may call (design §7.1, §7.10). */
export interface PersistenceActions {
  /** "Load latest data" (40.4). */
  loadLatest(): void;
  /**
   * Confirmed "Replace saved data with this tab's version" (40.5). Returns `null` when the call was
   * ignored as a repeat of an activation whose result is not rendered yet.
   */
  replaceSavedDataWithThisTab(): ReplaceOutcome | null;
}

type ActionSource = PersistenceStatusStore &
  Pick<PersistenceController, 'loadLatest' | 'replaceSavedDataWithThisTab'>;

function isActionSource(store: PersistenceStatusStore | null | undefined): store is ActionSource {
  return (
    store !== null &&
    store !== undefined &&
    'loadLatest' in store &&
    typeof store.loadLatest === 'function' &&
    'replaceSavedDataWithThisTab' in store &&
    typeof store.replaceSavedDataWithThisTab === 'function'
  );
}

/**
 * The controller's conflict actions for components, or `null` when the session has none: a
 * Session_Lock (40.11) or a session without a controller (21.7).
 *
 * A call is ignored while a previous call that already changed the controller state has not been
 * rendered yet (the same idea as `useSubmitGuard`, design §10.5). A call that changed nothing, for
 * example because storage was unavailable, does not block a later retry.
 */
export function usePersistenceActions(): PersistenceActions | null {
  const store = useContext(PersistenceStateContext);
  const isLocked = useSessionLocked();
  const guard = useSubmitGuard();
  const renderedState = useLatest(usePersistenceStatus());
  return useMemo(() => {
    if (isLocked || !isActionSource(store)) return null;
    const guarded = <T>(action: () => T): T | null => {
      const before = renderedState.current;
      if (before === null || guard.isRepeat(before)) return null;
      const result = action();
      if (store.getState() !== before) guard.remember(before);
      return result;
    };
    return {
      loadLatest: () => {
        guarded(() => {
          store.loadLatest();
        });
      },
      replaceSavedDataWithThisTab: () => guarded(() => store.replaceSavedDataWithThisTab()),
    };
  }, [isLocked, store, guard, renderedState]);
}
