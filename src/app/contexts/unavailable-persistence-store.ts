import type { PersistenceState } from '@/services/persistence-controller';
import type { PersistenceStatusStore } from './persistence-status';
const UNAVAILABLE_STATE: PersistenceState = { status: 'unavailable', conflict: null };
function subscribeToNothing(): () => void {
  return () => {
    // The state never changes, so there is nothing to unsubscribe from.
  };
}
/**
 * Status store for a normal session whose storage cannot be accessed (21.7). There is no
 * controller then, so this fixed state is what lets the 20.5 warning show. It has no `loadLatest`
 * or `replaceSavedDataWithThisTab`, so `usePersistenceActions` stays `null` and no conflict can
 * exist. It is not a controller and writes nothing.
 */
export const UNAVAILABLE_PERSISTENCE_STORE: PersistenceStatusStore<PersistenceState> = {
  getState: () => UNAVAILABLE_STATE,
  subscribe: subscribeToNothing,
};
