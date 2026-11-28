import {
  bootstrap,
  type BootHistory,
  type BootLocation,
  type BootResult,
} from '@/services/bootstrap';
import type { PersistenceTimers } from '@/services/persistence-controller';
import type { StorageLike } from '@/repositories/storage-like';
import { systemClock, type Clock } from '@/lib/clock';
import { createId } from '@/lib/id';
import type { FileDownloader } from '@/services/export-download';
import { createLateBoundPersistenceHost, type LateBoundPersistenceHost } from './persistence-host';
/** What a session needs besides the boot result (shared by `main.tsx` and the tests). */
export interface AppDeps {
  readonly clock: Clock;
  readonly newId: () => string;
  /** Created before `bootstrap`, bound to the mounted application by the normal session. */
  readonly host: LateBoundPersistenceHost;
  /** The export download; the browser download when absent (tests inject their own). */
  readonly download?: FileDownloader;
}
export interface AppEnvironment {
  /** `null` when the storage object could not be obtained (21.7). */
  readonly storage: StorageLike | null;
  readonly clock: Clock;
  readonly newId: () => string;
  readonly location: BootLocation;
  readonly history: BootHistory;
  readonly timers?: PersistenceTimers;
}
export interface PreparedApp {
  readonly boot: BootResult;
  readonly deps: AppDeps;
}
/**
 * Creates the late-bound host and runs `bootstrap` once, before anything renders. `main.tsx` and
 * `tests/support/render-app.tsx` both call it, so they run the same startup path.
 */
export function prepareApp(environment: AppEnvironment): PreparedApp {
  const host = createLateBoundPersistenceHost();
  const boot = bootstrap({
    storage: environment.storage,
    clock: environment.clock,
    newId: environment.newId,
    host: host.host,
    location: environment.location,
    history: environment.history,
    ...(environment.timers === undefined ? {} : { timers: environment.timers }),
  });
  return { boot, deps: { clock: environment.clock, newId: environment.newId, host } };
}
/** `window.localStorage`, or `null` when reading the property throws (blocked storage, 21.7). */
export function getBrowserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
/** The production environment of `main.tsx`. */
export function createBrowserEnvironment(): AppEnvironment {
  return {
    storage: getBrowserStorage(),
    clock: systemClock,
    newId: createId,
    location: window.location,
    history: window.history,
  };
}
