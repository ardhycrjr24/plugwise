import { useCallback, useContext, useSyncExternalStore } from 'react';
import { PersistenceStateContext } from '../contexts/app-contexts';

const subscribeToNothing = (): (() => void) => () => {};

/**
 * The persistence controller's current state, re-read whenever it notifies (design §6.2).
 * Returns `null` when the provider has no status store (no controller, for example in a
 * Session_Lock). The concrete state type arrives with the controller (Task 18).
 */
export function usePersistenceState(): unknown {
  const store = useContext(PersistenceStateContext);
  const subscribe = useCallback(
    (listener: () => void): (() => void) => store?.subscribe(listener) ?? subscribeToNothing(),
    [store]
  );
  const getSnapshot = useCallback((): unknown => store?.getState() ?? null, [store]);
  const state = useSyncExternalStore(subscribe, getSnapshot);
  if (store === undefined) {
    throw new Error('usePersistenceState must be used inside <AppStateProvider>.');
  }
  return state;
}
