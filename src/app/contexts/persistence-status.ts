/**
 * The smallest contract the application layer needs from the persistence controller's status
 * store (design §6.2: "`getState()` read with `useSyncExternalStore`", §7.1).
 *
 * The `PersistenceController` itself belongs to Task 18. Until it exists this interface is the only
 * thing `AppStateProvider` depends on, so the provider never imports infrastructure code. A
 * controller satisfies it structurally. `getState()` must return the same reference until the
 * state changes, as `useSyncExternalStore` requires.
 */
export interface PersistenceStatusStore<TState = unknown> {
  getState(): TState;
  subscribe(listener: () => void): () => void;
}
