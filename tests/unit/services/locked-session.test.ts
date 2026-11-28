/**
 * Locked-session boundary tests (Task 17.6; design §7.1, §7.11, §13.1; requirements 21.10, 21.11,
 * 37.13(b), 40.11; D-22, D-26). Node project: service and runtime boundary only.
 *
 * No fake or inert PersistenceController is used. A spy on `createPersistenceController` records
 * zero calls on the locked path, and listener absence on the real `window` is asserted in Task 22.6.
 */
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AppState } from '@/app/state/app-state';
import { appReducer } from '@/app/state/app-reducer';
import type { SessionPersistence } from '@/app/contexts/session-persistence';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { EMPTY_WORKING } from '@/lib/empty-working';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { bootstrap } from '@/services/bootstrap';
import * as persistenceController from '@/services/persistence-controller';
import { startLockedSession } from '@/services/locked-session';
import { PROPERTY_NUM_RUNS, arbPersistedData } from '../../support/arbitraries';
import { createTestHost } from '../../support/persistence-host';
import {
  MemoryStorage,
  createThrowingStorage,
  type StorageCall,
} from '../../support/memory-storage';

const FIXED_NOW = '2025-03-04T05:06:07.000Z';
const UNREADABLE_VALUE = '{ this is not a snapshot';
const WATCHED_EVENTS = ['storage', 'pagehide', 'visibilitychange', 'pageshow'] as const;
/** Far beyond the 250 ms quiet and 1000 ms max-wait windows of DP-15. */
const WELL_BEYOND_DEBOUNCE_MS = 60_000;

const clock = (): Date => new Date(FIXED_NOW);
const newId = (): string => 'unused-id';
const lockedDeps = { clock, newId };

/** The storage of design §7.2 holding an unreadable value, whose backup key always throws. */
function unreadableWithFailingBackup() {
  return createThrowingStorage(
    { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
    { [SNAPSHOT_STORAGE_KEY]: UNREADABLE_VALUE }
  );
}

/** Minimal injected event target (design §13.1) that records registrations and dispatches. */
class FakeEventTarget {
  readonly added: string[] = [];
  private readonly handlers = new Map<string, Array<() => void>>();

  addEventListener(type: string, handler: () => void): void {
    this.added.push(type);
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }

  listenerCount(type: string): number {
    return this.handlers.get(type)?.length ?? 0;
  }

  dispatch(type: string): void {
    for (const handler of this.handlers.get(type) ?? []) handler();
  }
}

/** Spies on ambient listener registration; each is restored by `vi.unstubAllGlobals`. */
function stubAmbientListeners() {
  const globalAdd = vi.fn();
  const windowAdd = vi.fn();
  vi.stubGlobal('addEventListener', globalAdd);
  vi.stubGlobal('window', { addEventListener: windowAdd });
  return { globalAdd, windowAdd };
}

function lockedState(): AppState {
  return startLockedSession(lockedDeps);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('startLockedSession result', () => {
  it('returns Demo_Data with both demo flags, startup origin and the shared empty working scenario', () => {
    const state = lockedState();

    expect(state.data).toEqual(DEMO_DATA);
    expect(state.data.isDemoData).toBe(true);
    expect(state.data.settings.isExampleTariff).toBe(true);
    expect(state.dataOrigin).toBe('startup');
    expect(state.dataGeneration).toBe(0);
    expect(state.persistence).toBe('sessionLocked');
    expect(state.working).toBe(EMPTY_WORKING);
  });
});

describe('startup to Session_Lock with a failing backup (37.13(b), 21.11)', () => {
  let ambient: ReturnType<typeof stubAmbientListeners>;

  beforeEach(() => {
    vi.useFakeTimers();
    ambient = stubAmbientListeners();
  });

  it('records only the failed startup read and the failed backup attempt, then nothing', () => {
    const storage = unreadableWithFailingBackup();
    vi.stubGlobal('localStorage', storage);
    const target = new FakeEventTarget();

    const result = bootstrap({ storage, clock, newId, host: createTestHost() });
    expect(result).toEqual({ kind: 'recovery', reason: 'backupFailed' });

    const expectedBeforeLock: StorageCall[] = [
      { method: 'getItem', key: SNAPSHOT_STORAGE_KEY, result: UNREADABLE_VALUE, threw: false },
      {
        method: 'setItem',
        key: SNAPSHOT_BACKUP_STORAGE_KEY,
        value: UNREADABLE_VALUE,
        threw: true,
      },
    ];
    expect(storage.calls).toEqual(expectedBeforeLock);
    const snapshotBeforeLock = [...storage.calls];

    const state = startLockedSession(lockedDeps);
    expect(state.persistence).toBe('sessionLocked');
    expect([...storage.calls]).toEqual(snapshotBeforeLock);

    vi.advanceTimersByTime(WELL_BEYOND_DEBOUNCE_MS);
    for (const type of WATCHED_EVENTS) target.dispatch(type);

    expect(vi.getTimerCount()).toBe(0);
    expect([...storage.calls]).toEqual(snapshotBeforeLock);
    expect(storage.callsOf('getItem')).toHaveLength(1);
    expect(storage.callsOf('setItem')).toHaveLength(1);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
    // The stored value stays in place for a retry after reload (21.6).
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE_VALUE);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(ambient.globalAdd).not.toHaveBeenCalled();
    expect(ambient.windowAdd).not.toHaveBeenCalled();
  });

  it('registers no listener and schedules no timer in the recovery path or startLockedSession', () => {
    const storage = unreadableWithFailingBackup();
    const target = new FakeEventTarget();

    bootstrap({ storage, clock, newId, host: createTestHost() });
    startLockedSession(lockedDeps);

    expect(vi.getTimerCount()).toBe(0);
    expect(ambient.globalAdd).not.toHaveBeenCalled();
    expect(ambient.windowAdd).not.toHaveBeenCalled();
    // Limit: neither function accepts an event target, so this target is never handed to them.
    // The fake target only shows that nothing in this test file attached a listener to it.
    expect(target.added).toEqual([]);
    for (const type of WATCHED_EVENTS) expect(target.listenerCount(type)).toBe(0);
  });
});

describe('no controller in a locked session (design §7.1, §7.11)', () => {
  type LockedVariant = Extract<SessionPersistence, { mode: 'locked' }>;

  it('types the locked SessionPersistence variant as exactly { mode: "locked" }', () => {
    expectTypeOf<LockedVariant>().toEqualTypeOf<{ readonly mode: 'locked' }>();
    expectTypeOf<keyof LockedVariant>().toEqualTypeOf<'mode'>();

    const locked: LockedVariant = { mode: 'locked' };
    // @ts-expect-error a locked session has no controller to read
    const read = locked.controller;
    // @ts-expect-error a locked session cannot carry a controller
    const withController: LockedVariant = { mode: 'locked', controller: undefined };

    expect(read).toBeUndefined();
    expect(withController).toBeDefined();
  });

  it('exposes no controller member on a locked SessionPersistence value', () => {
    const locked: SessionPersistence = { mode: 'locked' };
    const members = [
      'controller',
      'schedule',
      'flush',
      'loadLatest',
      'replaceSavedDataWithThisTab',
    ];

    expect(Object.keys(locked)).toEqual(['mode']);
    for (const member of members) expect(member in locked).toBe(false);
  });

  it('records zero createPersistenceController calls on the locked path, and one on a normal start', () => {
    const construct = vi.spyOn(persistenceController, 'createPersistenceController');
    try {
      const recovery = bootstrap({
        storage: unreadableWithFailingBackup(),
        clock,
        newId,
        host: createTestHost(),
      });
      startLockedSession(lockedDeps);
      expect(recovery.kind).toBe('recovery');
      expect(construct).not.toHaveBeenCalled();
      // Control: the spy does observe the construction point on the normal ready path.
      const normal = bootstrap({
        storage: new MemoryStorage(),
        clock,
        newId,
        host: createTestHost(),
      });
      expect(normal.kind).toBe('ready');
      expect(construct).toHaveBeenCalledTimes(1);
    } finally {
      construct.mockRestore();
    }
  });
  it('returns no controller from bootstrap recovery or startLockedSession', () => {
    const recovery = bootstrap({
      storage: unreadableWithFailingBackup(),
      clock,
      newId,
      host: createTestHost(),
    });
    const state = lockedState();

    expect(recovery.kind).toBe('recovery');
    expect(Object.keys(recovery).sort()).toEqual(['kind', 'reason']);
    expect('controller' in recovery).toBe(false);
    expect(Object.keys(state).sort()).toEqual([
      'data',
      'dataGeneration',
      'dataOrigin',
      'persistence',
      'working',
    ]);
    expect('controller' in state).toBe(false);
  });
});

describe('dataReplaced on a locked state (import and reset, D-26)', () => {
  function otherData(): PersistedData {
    return {
      appliances: [
        {
          id: 'a-1',
          name: 'Fan',
          category: 'Cooling',
          powerWatts: 40,
          hoursPerDay: 5,
          daysPerPeriod: 20,
          quantity: 2,
        },
      ],
      settings: {
        tariffPerKwh: 1800,
        currency: 'IDR',
        billingPeriodDays: 30,
        isExampleTariff: false,
      },
      scenarios: [],
      isDemoData: false,
    };
  }

  function watchStorageAndListeners() {
    const storage = createThrowingStorage(null);
    vi.stubGlobal('localStorage', storage);
    return { storage, ...stubAmbientListeners() };
  }

  it('applies an import-like replacement in memory, stays locked and touches no storage', () => {
    const watch = watchStorageAndListeners();
    const incoming = otherData();

    const next = appReducer(lockedState(), {
      type: 'dataReplaced',
      data: incoming,
      origin: 'local',
    });

    expect(next.data).toBe(incoming);
    expect(next.dataOrigin).toBe('local');
    expect(next.dataGeneration).toBe(1);
    expect(next.working).toBe(EMPTY_WORKING);
    expect(next.persistence).toBe('sessionLocked');
    expect('controller' in next).toBe(false);
    expect(watch.storage.calls).toEqual([]);
    expect(watch.globalAdd).not.toHaveBeenCalled();
    expect(watch.windowAdd).not.toHaveBeenCalled();
  });

  it('applies a reset-like replacement with Demo_Data after an import, stays locked, touches no storage', () => {
    const watch = watchStorageAndListeners();

    const imported = appReducer(lockedState(), {
      type: 'dataReplaced',
      data: otherData(),
      origin: 'local',
    });
    const reset = appReducer(imported, { type: 'dataReplaced', data: DEMO_DATA, origin: 'local' });

    expect(reset.data).toBe(DEMO_DATA);
    expect(reset.dataGeneration).toBe(2);
    expect(reset.persistence).toBe('sessionLocked');
    expect(watch.storage.calls).toEqual([]);
  });

  it('keeps persistence locked and storage untouched for any valid replacement data', () => {
    const watch = watchStorageAndListeners();

    // Feature: plugwise, locked-session invariant (Task 17.6; not a numbered design property)
    fc.assert(
      fc.property(arbPersistedData, fc.constantFrom('local', 'external'), (data, origin) => {
        const next = appReducer(lockedState(), { type: 'dataReplaced', data, origin });
        return (
          next.persistence === 'sessionLocked' &&
          next.data === data &&
          next.dataGeneration === 1 &&
          watch.storage.calls.length === 0
        );
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });
});
