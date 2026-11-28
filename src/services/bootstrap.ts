/**
 * Startup load sequence (design §7.4, §7.6, §7.11; requirements 21.1–21.9, 27.8; D-22).
 *
 * `bootstrap` is synchronous and runs before the first render. It reads and validates the stored
 * snapshot through the repository, protects unreadable data by copying it verbatim to the backup
 * key before anything else is written, and reports one of two outcomes:
 *
 * - `ready`: an initial state (stored data or Demo_Data), the observed persistence status and
 *   notices to show.
 * - `recovery`: the unreadable stored value could not be backed up. Nothing is loaded and nothing
 *   is written to either key; the stored value stays in place and a reload retries the backup.
 *
 * Nothing in this module calls `removeItem`, so the backup is never deleted (21.9).
 */
import type { AppState, PersistenceMode } from '@/app/state/app-state';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Clock } from '@/lib/clock';
import { EMPTY_WORKING } from '@/lib/empty-working';
import {
  createSnapshotRepository,
  type SnapshotRepository,
  type WriteOutcome,
} from '@/repositories/snapshot-repository';
import type { StorageLike } from '@/repositories/storage-like';
import {
  createPersistenceController,
  systemTimers,
  type PersistenceController,
  type PersistenceHost,
  type PersistenceTimers,
} from './persistence-controller';

/** Hash a missing, `#` or `#/` URL hash is replaced with (27.8). */
const DASHBOARD_HASH = '#/dashboard';
const REDIRECT_SOURCE_HASHES: readonly string[] = ['', '#', '#/'];

/** The two messages bootstrap can ask the shell to show (design §7.4). */
export type BootNotice =
  /** 21.4: the stored value was unreadable and a backup copy was kept. Stays until dismissed. */
  | 'unreadableDataBackedUp'
  /** 21.7 / 20.5: the persistent "changes are not being saved" warning, with no dismiss control. */
  | 'storageUnavailable';

/**
 * Persistence status the startup sequence observed (design §7.6). It is the initial status of the
 * PersistenceController returned with a `ready` result.
 *
 * - `ok`: storage was readable and every startup write that was needed succeeded (or none was).
 * - `failing`: storage was readable but the immediate Demo_Data write failed (DP-14, 20.5).
 * - `unavailable`: storage could not be read at all (21.7); no write was attempted.
 */
export type BootPersistenceStatus = 'ok' | 'failing' | 'unavailable';

/** The browser `history` members the redirect needs (injectable for tests). */
export interface BootHistory {
  readonly state: unknown;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

/** The browser `location` member the redirect needs (injectable for tests). */
export interface BootLocation {
  readonly hash: string;
}

export interface BootDeps {
  /**
   * The storage to use. `null` means the storage object itself could not be obtained (for example
   * accessing `window.localStorage` threw), which is treated like unreadable access (21.7).
   */
  readonly storage: StorageLike | null;
  /** Source of `lastModified` for the snapshots bootstrap writes (20.2). */
  readonly clock: Clock;
  /** Id source shared with `startLockedSession` (design §7.11); bootstrap itself uses fixed Demo_Data ids. */
  readonly newId: () => string;
  /** When both are given, an empty, `#` or `#/` hash is replaced by `#/dashboard` (27.8). */
  readonly location?: BootLocation;
  readonly history?: BootHistory;
  /** Timer functions for the PersistenceController; defaults to the global timers. */
  readonly timers?: PersistenceTimers;
  /**
   * Application-layer access for the PersistenceController (unsaved changes, current data, atomic
   * external load; design §7.10). Not used by a locked session or when storage is unavailable.
   */
  readonly host: PersistenceHost;
}

export type BootResult =
  | {
      readonly kind: 'ready';
      readonly state: AppState;
      /**
       * A PersistenceController whenever storage is accessible, created only through
       * `createPersistenceController`. `null` only for 21.7 (storage inaccessible: nothing can
       * write). Never present on `recovery` or in a Session_Lock.
       */
      readonly controller: PersistenceController | null;
      /** The controller's initial status; see `BootPersistenceStatus`. */
      readonly persistenceStatus: BootPersistenceStatus;
      readonly notices: readonly BootNotice[];
    }
  | { readonly kind: 'recovery'; readonly reason: 'backupFailed' };

/**
 * Builds the state a session starts with. `startLockedSession` shares it with `persistence`
 * `'sessionLocked'`, so both startup paths produce the same shape (design §7.11).
 */
export function createStartupState(
  data: PersistedData,
  persistence: PersistenceMode = 'normal'
): AppState {
  // EMPTY_WORKING is the same object createInitialState uses, so the reducer's identity check
  // (`withWorking`) treats a bootstrap state exactly like createInitialState(data).
  return {
    data,
    dataOrigin: 'startup',
    dataGeneration: 0,
    working: EMPTY_WORKING,
    persistence,
  };
}

function redirectEmptyHash(deps: BootDeps): void {
  const { location, history } = deps;
  if (location === undefined || history === undefined) return;
  if (!REDIRECT_SOURCE_HASHES.includes(location.hash)) return;
  // replaceState keeps `history.length` unchanged and passes the existing state through (27.8).
  history.replaceState(history.state, '', DASHBOARD_HASH);
}

/** What the controller needs about readable storage; `initialRaw` is `null` when nothing is stored. */
interface StorageAccess {
  readonly repository: SnapshotRepository;
  readonly storage: StorageLike;
  /** The raw string this tab last read or wrote at startup. */
  readonly initialRaw: string | null;
}

function ready(
  deps: BootDeps,
  data: PersistedData,
  persistenceStatus: BootPersistenceStatus,
  notices: readonly BootNotice[],
  access: StorageAccess | null
): BootResult {
  redirectEmptyHash(deps);
  return {
    kind: 'ready',
    state: createStartupState(data),
    // 21.7: without readable storage there is no repository and no controller that could write.
    controller:
      access === null || persistenceStatus === 'unavailable'
        ? null
        : createPersistenceController({
            repository: access.repository,
            storage: access.storage,
            clock: deps.clock,
            timers: deps.timers ?? systemTimers,
            initialStatus: persistenceStatus,
            initialRaw: access.initialRaw,
            host: deps.host,
            // Only the failed Demo_Data bootstrap write is retried; stored data is never re-queued.
            ...(persistenceStatus === 'failing' ? { initialPending: data } : {}),
          }),
    persistenceStatus,
    notices,
  };
}

/**
 * Writes the Demo_Data snapshot now (DP-14). The storage was readable, so a failed write is
 * `failing` (design §7.6), not `unavailable`, and it adds no notice that claims otherwise.
 */
function writeDemoSnapshot(repository: SnapshotRepository, deps: BootDeps): WriteOutcome {
  return repository.write(DEMO_DATA, deps.clock().toISOString());
}

/**
 * Runs the startup load sequence once, synchronously.
 *
 * @param deps - injected storage, clock, id source and optional location/history
 */
export function bootstrap(deps: BootDeps): BootResult {
  if (deps.storage === null)
    return ready(deps, DEMO_DATA, 'unavailable', ['storageUnavailable'], null);

  const repository = createSnapshotRepository(deps.storage);
  const outcome = repository.read();

  switch (outcome.kind) {
    case 'unavailable':
      // 21.7: no write is attempted and this is not a Recovery_Screen.
      return ready(deps, DEMO_DATA, 'unavailable', ['storageUnavailable'], null);

    case 'valid': {
      // 21.8: stored values are loaded as they are; nothing is rewritten.
      const { appliances, settings, scenarios, isDemoData } = outcome.snapshot;
      return ready(deps, { appliances, settings, scenarios, isDemoData }, 'ok', [], {
        repository,
        storage: deps.storage,
        initialRaw: outcome.raw,
      });
    }

    case 'empty': {
      // 21.2 and DP-14: Demo_Data, written immediately, no message.
      const demo = writeDemoSnapshot(repository, deps);
      // A failed write leaves the key empty, which is what this tab last saw.
      return ready(deps, DEMO_DATA, demo.ok ? 'ok' : 'failing', [], {
        repository,
        storage: deps.storage,
        initialRaw: demo.ok ? demo.raw : null,
      });
    }

    case 'unreadable': {
      // 21.3: the raw string is copied to the backup key before anything touches the main key.
      const backup = repository.writeBackup(outcome.raw);
      if (!backup.ok) {
        // 21.6: nothing written, nothing loaded, hash untouched; a reload retries the backup.
        return { kind: 'recovery', reason: 'backupFailed' };
      }
      // 21.4 and DP-14: Demo_Data replaces the unreadable value only after the backup succeeded.
      const demo = writeDemoSnapshot(repository, deps);
      // A failed write leaves the unreadable value stored, so that raw is the last one seen.
      return ready(deps, DEMO_DATA, demo.ok ? 'ok' : 'failing', ['unreadableDataBackedUp'], {
        repository,
        storage: deps.storage,
        initialRaw: demo.ok ? demo.raw : outcome.raw,
      });
    }
  }
}
