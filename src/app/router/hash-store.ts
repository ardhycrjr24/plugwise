import { DASHBOARD_HASH, REDIRECT_SOURCE_HASHES } from './routes';

/** The browser members the hash store needs (injectable for tests). */
export interface HashWindow {
  readonly location: { readonly hash: string };
  readonly history: {
    readonly state: unknown;
    replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  };
  addEventListener(type: 'hashchange', listener: () => void): void;
  removeEventListener(type: 'hashchange', listener: () => void): void;
}

export interface HashStore {
  subscribe(listener: () => void): () => void;
  /** The raw `location.hash` string, so snapshots compare equal for an unchanged URL. */
  getSnapshot(): string;
}

/**
 * External store over `location.hash` for `useSyncExternalStore`.
 *
 * On subscribing and on `hashchange`, an empty, `#` or `#/` hash is replaced by `#/dashboard` with `replaceState`
 * (no new history entry, 27.8). `replaceState` fires no `hashchange`, so subscribers are notified
 * manually. An unknown hash is left untouched (DP-20, A-52).
 */
export function createHashStore(win: HashWindow): HashStore {
  const listeners = new Set<() => void>();

  const redirectEmptyHash = (): void => {
    if (REDIRECT_SOURCE_HASHES.includes(win.location.hash)) {
      win.history.replaceState(win.history.state, '', DASHBOARD_HASH);
    }
  };

  const handleHashChange = (): void => {
    redirectEmptyHash();
    listeners.forEach((listener) => {
      listener();
    });
  };

  return {
    subscribe(listener) {
      if (listeners.size === 0) {
        win.addEventListener('hashchange', handleHashChange);
        // A normal start already replaced the hash in bootstrap, so this is a no-op there. After
        // the Recovery_Screen (which never reads or changes the hash, 21.6) the shell mounts with
        // the original hash, and the same 27.8 redirect must apply. `useSyncExternalStore` re-reads
        // the snapshot after subscribing, so no listener call is needed here.
        redirectEmptyHash();
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) win.removeEventListener('hashchange', handleHashChange);
      };
    },
    getSnapshot: () => win.location.hash,
  };
}
