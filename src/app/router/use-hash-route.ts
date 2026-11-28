import { useMemo, useSyncExternalStore } from 'react';

import { createHashStore, type HashStore } from './hash-store';
import { parseHash, type RouteMatch } from './routes';

let browserStore: HashStore | null = null;

function getBrowserStore(): HashStore {
  browserStore ??= createHashStore(window);
  return browserStore;
}

const subscribe = (listener: () => void): (() => void) => getBrowserStore().subscribe(listener);
const getSnapshot = (): string => getBrowserStore().getSnapshot();

/**
 * Current route, derived from `location.hash` (27.1, 27.6). The snapshot is the hash string, and
 * parsing happens outside it, so the returned match keeps its identity until the hash changes.
 */
export function useHashRoute(): RouteMatch {
  // The app is client-only (no SSR), so the client snapshot doubles as the server snapshot.
  const hash = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => parseHash(hash), [hash]);
}
