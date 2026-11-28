/**
 * PersistenceController: debounced snapshot writes, flush, write-failure status and cross-tab
 * conflict protection (design §7.1, §7.5, §7.6, §7.10; requirements 20.1, 20.2, 20.5, 20.7, 20.8,
 * 21.7, 40.1–40.9, 40.11; DP-15, D-19, D-22, D-26).
 *
 * It exists only in a normal session and is created only through `createPersistenceController`,
 * which `bootstrap` alone calls. A locked session never constructs one (design §7.1, D-22): it has
 * no listeners, no conflict state and writes nothing.
 *
 * `schedule` takes plain `PersistedData`. The caller (`usePersistenceSync`, a later wiring task)
 * is responsible for scheduling only data whose `dataOrigin` is `'local'` (design §7.5), so startup
 * and externally loaded data are never written back. The Working_Scenario is not part of
 * `PersistedData` and is therefore never written.
 *
 * Cross-tab protection (design §7.10): the controller keeps `lastKnownRaw`, the exact string this
 * tab last read or wrote. Another tab's value is detected from the `storage` event, from the raw
 * comparison before every write, and when the tab becomes visible again. The stored value is always
 * classified by `SnapshotRepository.read`, so the migration and validation rules are the startup
 * ones. Nothing is written to the snapshot key while a Cross_Tab_Conflict is unresolved (40.6).
 */
import type { ApplicationSnapshot, PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Clock } from '@/lib/clock';
import type { SnapshotRepository, WriteOutcome } from '@/repositories/snapshot-repository';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import type { StorageLike } from '@/repositories/storage-like';

/** Quiet period after the last change before a write (DP-15). */
export const DEBOUNCE_QUIET_MS = 250;
/** Longest a change may stay unwritten while changes keep arriving (20.1, DP-15). */
export const DEBOUNCE_MAX_WAIT_MS = 1000;
/** Polite notice shown when another tab's data is loaded without a conflict (40.2). */
export const UPDATED_IN_ANOTHER_TAB_MESSAGE = 'Data was updated in another tab.';

/** `'failing'` = 20.5 write failure; `'unavailable'` = 21.7 (no write is ever attempted). */
export type StorageStatus = 'ok' | 'failing' | 'unavailable';

/** The newest value another tab left under the snapshot key (40.8). */
export type IncomingExternal =
  | { readonly kind: 'valid'; readonly raw: string; readonly snapshot: ApplicationSnapshot }
  | { readonly kind: 'unreadable'; readonly raw: string }
  | { readonly kind: 'removed' };

export interface ConflictState {
  /** Newest foreign value seen (40.8). */
  readonly incoming: IncomingExternal;
  /**
   * Mid-session backup failure (40.4, 40.5): the stored value was left in place and the tab stays
   * in the conflict, unresolved, with persistence suspended (40.6). It is not a Session_Lock (40.11).
   */
  readonly notice: 'backupFailed' | null;
}

export interface PersistenceState {
  readonly status: StorageStatus;
  /** Non-null = Cross_Tab_Conflict (40.3, D-19). */
  readonly conflict: ConflictState | null;
}

/**
 * Outcome of the confirmed replace. `backupFailed`: an unreadable stored value could not be backed up,
 * so it was left in place and nothing was written. `noConflict`: replace was called while no
 * Cross_Tab_Conflict exists; nothing was read, written or changed (OD-26). `unavailable` keeps meaning
 * that storage cannot be accessed.
 */
export type ReplaceOutcome =
  WriteOutcome | { readonly ok: false; readonly reason: 'backupFailed' | 'noConflict' };

/** Message the shell shows after the controller loaded data on this tab's behalf. */
export type ExternalLoadNotice =
  /** 40.2: polite notice `UPDATED_IN_ANOTHER_TAB_MESSAGE`. */
  | 'updatedInAnotherTab'
  /** 40.4 / 21.4: an unreadable stored value was backed up and Demo_Data was loaded. */
  | 'unreadableDataBackedUp';

/**
 * What the controller needs from the application layer. `services` may not import `src/app` at
 * runtime, so the application supplies these through injection (design §6.5, §7.10). The design
 * does not name this interface; its members are the smallest set §7.10 requires.
 */
export interface PersistenceHost {
  /**
   * True while a registered Unsaved_Change source is dirty (design §6.5 sources 2 to 4). The
   * controller adds source 1, its own unwritten `pending` data. The registry of
   * `src/app/unsaved-changes.ts` satisfies this member structurally.
   */
  hasUnsavedChanges(): boolean;
  /** This tab's current in-memory data: written by a confirmed replace. It must always return the latest state (late-bound). */
  getData(): PersistedData;
  /**
   * Applies `data` in one state update: `dataReplaced` with origin `'external'` (resets the
   * Working_Scenario, bumps `dataGeneration`). The controller never schedules it afterwards.
   */
  applyExternalData(data: PersistedData, notice: ExternalLoadNotice | null): void;
}

export interface PersistenceController {
  getState(): PersistenceState;
  subscribe(listener: () => void): () => void;
  /**
   * Records `data` as pending and arms the quiet and max-wait timers. The last call wins. While a
   * Cross_Tab_Conflict is unresolved it only records `pending` (40.6).
   */
  schedule(data: PersistedData): void;
  /** Writes the pending data now, if any. Never starts a timer and never writes in a conflict. */
  flush(): void;
  /**
   * Handles `pagehide`, `storage` and `pageshow` on `win`, and `visibilitychange` on
   * `win.document` (the browser fires it on the document). The result removes each listener from
   * the target it was added to. `pagehide` and hidden `visibilitychange` flush; the others only
   * check for another tab's value.
   */
  attachWindowListeners(win: Window): () => void;
  /** "Load latest data" (40.4). Does nothing outside a Cross_Tab_Conflict. */
  loadLatest(): void;
  /**
   * Confirmed "Replace saved data with this tab's version" (40.5); called only after the
   * Confirmation_Dialog is confirmed. Outside a Cross_Tab_Conflict it touches nothing and returns
   * `{ ok: false, reason: 'noConflict' }`.
   */
  replaceSavedDataWithThisTab(): ReplaceOutcome;
}

export type TimerHandle = ReturnType<typeof setTimeout>;

/** Injectable timer functions (design §7.1). Tests pass fake timers. */
export interface PersistenceTimers {
  setTimeout(callback: () => void, delayMs: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

/** Resolves the global timers at call time, so fake timers installed later are honoured. */
export const systemTimers: PersistenceTimers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    clearTimeout(handle);
  },
};

export interface PersistenceControllerDeps {
  readonly repository: SnapshotRepository;
  /**
   * The storage behind `repository`. A `storage` event is for this controller only when its
   * `storageArea` is this object (40.1); in the browser it is `window.localStorage`.
   */
  readonly storage: StorageLike;
  /** Source of `lastModified` for each write (20.2). */
  readonly clock: Clock;
  readonly timers: PersistenceTimers;
  /** Status the startup sequence observed (design §7.4). */
  readonly initialStatus: StorageStatus;
  /**
   * The raw value this tab last read or wrote at startup (`null` = no stored value). `bootstrap`
   * supplies the valid raw it read, or the raw its own Demo_Data write stored.
   */
  readonly initialRaw: string | null;
  /** Application-layer access (unsaved changes, current data, atomic load). */
  readonly host: PersistenceHost;
  /**
   * Internal to `bootstrap`: the Demo_Data snapshot whose immediate startup write failed, so
   * `flush()` and `pagehide` can retry it. It is never ordinary startup/external data and arms no
   * timer; the next `schedule` replaces it.
   */
  readonly initialPending?: PersistedData;
}

/** The members of a `StorageEvent` the controller reads (a jsdom or real event satisfies it). */
interface StorageEventLike {
  readonly key: string | null;
  readonly storageArea: unknown;
}

function isStorageEventLike(event: Event): event is Event & StorageEventLike {
  return 'key' in event && 'storageArea' in event;
}

function isPersistedPageShow(event: Event): boolean {
  return 'persisted' in event && event.persisted === true;
}

function toPersistedData(snapshot: ApplicationSnapshot): PersistedData {
  const { appliances, settings, scenarios, isDemoData } = snapshot;
  return { appliances, settings, scenarios, isDemoData };
}

/** Creates a controller. This is the single construction point; only `bootstrap` calls it. */
export function createPersistenceController(
  deps: PersistenceControllerDeps
): PersistenceController {
  const { repository, storage, clock, timers, host } = deps;
  const listeners = new Set<() => void>();
  let state: PersistenceState = { status: deps.initialStatus, conflict: null };
  let pending: PersistedData | null = deps.initialPending ?? null;
  let lastKnownRaw: string | null = deps.initialRaw;
  let quietTimer: TimerHandle | null = null;
  let maxWaitTimer: TimerHandle | null = null;

  function clearTimers(): void {
    if (quietTimer !== null) timers.clearTimeout(quietTimer);
    if (maxWaitTimer !== null) timers.clearTimeout(maxWaitTimer);
    quietTimer = null;
    maxWaitTimer = null;
  }

  /** Replaces the state in one step and notifies only when `status` or `conflict` changed. */
  function setState(next: PersistenceState): void {
    if (next.status === state.status && next.conflict === state.conflict) return;
    state = next;
    for (const listener of [...listeners]) listener();
  }

  function incomingOf(outcome: ReturnType<SnapshotRepository['read']>): IncomingExternal | null {
    switch (outcome.kind) {
      case 'valid':
        return { kind: 'valid', raw: outcome.raw, snapshot: outcome.snapshot };
      case 'unreadable':
        return { kind: 'unreadable', raw: outcome.raw };
      case 'empty':
        return { kind: 'removed' };
      case 'unavailable':
        // The stored value cannot be read, so nothing can be said about another tab (21.7).
        return null;
    }
  }

  function rawOf(incoming: IncomingExternal): string | null {
    return incoming.kind === 'removed' ? null : incoming.raw;
  }

  function hasUnsavedChange(): boolean {
    return pending !== null || host.hasUnsavedChanges();
  }

  function enterOrUpdateConflict(incoming: IncomingExternal): void {
    clearTimers();
    const current = state.conflict;
    if (current === null) {
      setState({ status: state.status, conflict: { incoming, notice: null } });
      return;
    }
    if (rawOf(current.incoming) === rawOf(incoming) && current.incoming.kind === incoming.kind) {
      return;
    }
    // 40.8: the newest value replaces the previous one. The backup notice described the previous
    // stored value, so it does not carry over to a different one.
    setState({ status: state.status, conflict: { incoming, notice: null } });
  }

  /**
   * Reads the stored value and applies the decision table of design §7.10 when it differs from
   * `lastKnownRaw`. Never writes the snapshot key.
   */
  function checkForExternalChange(): void {
    if (state.status === 'unavailable') return;
    const incoming = incomingOf(repository.read());
    if (incoming === null) return;
    const raw = rawOf(incoming);
    if (state.conflict === null && raw === lastKnownRaw) return;
    if (state.conflict !== null) {
      enterOrUpdateConflict(incoming);
      return;
    }
    if (incoming.kind === 'valid' && !hasUnsavedChange()) {
      // 40.2: one atomic load, no write, no rewrite of the stored value.
      lastKnownRaw = incoming.raw;
      host.applyExternalData(toPersistedData(incoming.snapshot), 'updatedInAnotherTab');
      return;
    }
    enterOrUpdateConflict(incoming);
  }

  /** Writes the latest pending data. Pending is kept on failure; there is no retry loop. */
  function write(): void {
    clearTimers();
    if (pending === null) return;
    // 40.6: nothing is written to the snapshot key while a conflict is unresolved.
    if (state.conflict !== null) return;
    // 40.7: write only over the value this tab last read or wrote.
    const stored = repository.readRaw();
    // `null` is a removed value and must be compared; only the `{ unavailable }` object is skipped.
    const isUnreadableStorage = typeof stored === 'object' && stored !== null;
    if (!isUnreadableStorage && stored !== lastKnownRaw) {
      // `pending` is an Unsaved_Change, so any foreign value enters the conflict (40.3, 40.7).
      checkForExternalChange();
      return;
    }
    const outcome = repository.write(pending, clock().toISOString());
    if (outcome.ok) {
      pending = null;
      lastKnownRaw = outcome.raw;
      setState({ status: 'ok', conflict: null });
    } else {
      setState({ status: 'failing', conflict: null });
    }
  }

  function schedule(data: PersistedData): void {
    // 21.7: storage is unavailable, so nothing is recorded, written or timed.
    if (state.status === 'unavailable') return;
    pending = data;
    // 40.6: during a conflict only `pending` is recorded; no timer can write it.
    if (state.conflict !== null) return;
    if (quietTimer !== null) timers.clearTimeout(quietTimer);
    quietTimer = timers.setTimeout(write, DEBOUNCE_QUIET_MS);
    // The max-wait timer starts at the first unsaved change and is not reset by later ones.
    maxWaitTimer ??= timers.setTimeout(write, DEBOUNCE_MAX_WAIT_MS);
  }

  function flush(): void {
    if (state.status === 'unavailable') return;
    write();
  }

  function setBackupFailedNotice(): void {
    const { conflict } = state;
    if (conflict === null || conflict.notice === 'backupFailed') return;
    setState({ status: state.status, conflict: { ...conflict, notice: 'backupFailed' } });
  }

  /** Ends the conflict after Demo_Data replaced an absent or unreadable stored value (DP-14). */
  function loadDemoData(storedRaw: string | null, notice: ExternalLoadNotice | null): void {
    clearTimers();
    const outcome = repository.write(DEMO_DATA, clock().toISOString());
    if (outcome.ok) {
      pending = null;
      lastKnownRaw = outcome.raw;
      setState({ status: 'ok', conflict: null });
    } else {
      // Same as a failed startup write: the stored value is unchanged and the write is retried.
      pending = DEMO_DATA;
      lastKnownRaw = storedRaw;
      setState({ status: 'failing', conflict: null });
    }
    host.applyExternalData(DEMO_DATA, notice);
  }

  function loadLatest(): void {
    if (state.conflict === null) return;
    const outcome = repository.read();
    switch (outcome.kind) {
      case 'valid':
        clearTimers();
        pending = null;
        lastKnownRaw = outcome.raw;
        setState({ status: 'ok', conflict: null });
        host.applyExternalData(toPersistedData(outcome.snapshot), null);
        return;
      case 'empty':
        loadDemoData(null, null);
        return;
      case 'unreadable': {
        // 21.3: the raw value is copied to the backup key before anything touches the main key.
        if (!repository.writeBackup(outcome.raw).ok) {
          setBackupFailedNotice();
          return;
        }
        loadDemoData(outcome.raw, 'unreadableDataBackedUp');
        return;
      }
      case 'unavailable':
        // Nothing can be read, so the conflict cannot be resolved from the stored value.
        return;
    }
  }

  function replaceSavedDataWithThisTab(): ReplaceOutcome {
    if (state.conflict === null) return { ok: false, reason: 'noConflict' };
    const stored = repository.read();
    // An unverifiable stored value is never overwritten (OD-27, OD-28); everything stays as is.
    if (stored.kind === 'unavailable') return { ok: false, reason: 'unavailable' };
    if (stored.kind === 'unreadable' && !repository.writeBackup(stored.raw).ok) {
      setBackupFailedNotice();
      return { ok: false, reason: 'backupFailed' };
    }
    // The user confirmed overwriting whatever is stored now, so it becomes the known value.
    if (stored.kind === 'valid' || stored.kind === 'unreadable') lastKnownRaw = stored.raw;
    if (stored.kind === 'empty') lastKnownRaw = null;
    clearTimers();
    const data = host.getData();
    const outcome = repository.write(data, clock().toISOString());
    if (outcome.ok) {
      pending = null;
      lastKnownRaw = outcome.raw;
      setState({ status: 'ok', conflict: null });
    } else {
      pending = data;
      setState({ status: 'failing', conflict: null });
    }
    return outcome;
  }

  function attachWindowListeners(win: Window): () => void {
    const onPageHide = (): void => flush();
    const doc = win.document;
    const onVisibilityChange = (): void => {
      if (doc.visibilityState === 'hidden') {
        flush();
      } else {
        checkForExternalChange();
      }
    };
    const onStorage = (event: Event): void => {
      if (!isStorageEventLike(event)) return;
      // `key === null` is storage.clear(); any other key or storage area is not ours (40.1).
      if (event.key !== null && event.key !== SNAPSHOT_STORAGE_KEY) return;
      if (event.storageArea !== storage) return;
      checkForExternalChange();
    };
    const onPageShow = (event: Event): void => {
      if (isPersistedPageShow(event)) checkForExternalChange();
    };
    win.addEventListener('pagehide', onPageHide);
    doc.addEventListener('visibilitychange', onVisibilityChange);
    win.addEventListener('storage', onStorage);
    win.addEventListener('pageshow', onPageShow);
    return () => {
      win.removeEventListener('pagehide', onPageHide);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      win.removeEventListener('storage', onStorage);
      win.removeEventListener('pageshow', onPageShow);
    };
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    schedule,
    flush,
    attachWindowListeners,
    loadLatest,
    replaceSavedDataWithThisTab,
  };
}
