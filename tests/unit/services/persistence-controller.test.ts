/**
 * Persistence controller tests (Tasks 18.1 smoke checks, 18.2 debounce, flush, failure and
 * Property 35, 18.4 cross-tab conflict tests). Normal session only: no locked-session assertion
 * belongs here, and Property 47 is written in Task 18.6.
 */
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot, canExport, serializeSnapshot } from '@/domain/serialization/snapshot';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  createPersistenceController,
  systemTimers,
  UPDATED_IN_ANOTHER_TAB_MESSAGE,
  type PersistenceController,
  type PersistenceHost,
  type StorageStatus,
} from '@/services/persistence-controller';
import { PROPERTY_NUM_RUNS, arbPersistedData } from '../../support/arbitraries';
import {
  MemoryStorage,
  createSpyStorage,
  createThrowingStorage,
  type SpyStorage,
  type StorageLike,
} from '../../support/memory-storage';
import { createTestHost } from '../../support/persistence-host';

const clock = (): Date => new Date('2025-03-04T05:06:07.000Z');

/** The raw value the controller starts from: what the storage holds now (`null` when empty). */
function currentRaw(storage: StorageLike): string | null {
  const raw = createSnapshotRepository(storage).readRaw();
  return typeof raw === 'object' ? null : raw;
}
function create(
  storage: StorageLike,
  initialStatus: StorageStatus = 'ok',
  host: PersistenceHost = createTestHost()
): PersistenceController {
  return createPersistenceController({
    repository: createSnapshotRepository(storage),
    storage,
    clock,
    timers: systemTimers,
    initialStatus,
    // Unavailable storage is never read, so the helper does not read it either.
    initialRaw: initialStatus === 'unavailable' ? null : currentRaw(storage),
    host,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createPersistenceController smoke checks', () => {
  it('writes the scheduled snapshot after the quiet period and leaves no timers', () => {
    const storage = new MemoryStorage();
    const controller = create(storage);
    controller.schedule(DEMO_DATA);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(250);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps status failing and pending data after a failed write, then recovers', () => {
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const controller = create(storage);
    const seen: StorageStatus[] = [];
    controller.subscribe(() => seen.push(controller.getState().status));
    const before = controller.getState();
    controller.schedule(DEMO_DATA);
    vi.advanceTimersByTime(1000);
    expect(controller.getState().status).toBe('failing');
    expect(controller.getState()).not.toBe(before);
    expect(vi.getTimerCount()).toBe(0);
    const working = new MemoryStorage();
    const recovering = create(working, 'failing');
    recovering.schedule(DEMO_DATA);
    recovering.flush();
    expect(recovering.getState().status).toBe('ok');
    expect(seen).toEqual(['failing']);
  });

  it('never writes or arms a timer when storage is unavailable', () => {
    const storage = new MemoryStorage();
    const controller = create(storage, 'unavailable');
    controller.schedule(DEMO_DATA);
    controller.flush();
    expect(vi.getTimerCount()).toBe(0);
    expect(storage.size).toBe(0);
    expect(controller.getState().status).toBe('unavailable');
  });

  it('registers visibilitychange on the document and the other events on the window', () => {
    const log: string[] = [];
    const winHandlers = new Map<string, () => void>();
    const docHandlers = new Map<string, () => void>();
    const document = {
      visibilityState: 'visible',
      addEventListener(type: string, handler: () => void) {
        log.push(`add document ${type}`);
        docHandlers.set(type, handler);
      },
      removeEventListener(type: string, handler: () => void) {
        if (docHandlers.get(type) === handler) log.push(`remove document ${type}`);
      },
    };
    const win = {
      document,
      addEventListener(type: string, handler: () => void) {
        log.push(`add window ${type}`);
        winHandlers.set(type, handler);
      },
      removeEventListener(type: string, handler: () => void) {
        if (winHandlers.get(type) === handler) log.push(`remove window ${type}`);
      },
    };
    const storage = new MemoryStorage();
    const controller = create(storage);
    // The fake implements only the members attachWindowListeners uses.
    const cleanup = controller.attachWindowListeners(win as unknown as Window);
    expect([...log].sort()).toEqual(
      [
        'add document visibilitychange',
        'add window pageshow',
        'add window pagehide',
        'add window storage',
      ].sort()
    );
    expect(winHandlers.has('visibilitychange')).toBe(false);
    controller.schedule(DEMO_DATA);
    docHandlers.get('visibilitychange')?.();
    expect(storage.size).toBe(0);
    document.visibilityState = 'hidden';
    docHandlers.get('visibilitychange')?.();
    expect(storage.size).toBe(1);
    log.length = 0;
    cleanup();
    expect([...log].sort()).toEqual(
      [
        'remove document visibilitychange',
        'remove window pageshow',
        'remove window pagehide',
        'remove window storage',
      ].sort()
    );
  });
});
/** A distinguishable, valid data set: differs from DEMO_DATA by its tariff only. */
function dataWithTariff(tariffPerKwh: number): PersistedData {
  return { ...DEMO_DATA, settings: { ...DEMO_DATA.settings, tariffPerKwh } };
}

const CLOCK_ISO = clock().toISOString();

describe('debounce', () => {
  it('does not write on the first schedule', () => {
    const storage = createSpyStorage();
    create(storage).schedule(DEMO_DATA);
    expect(storage.callsOf('setItem')).toHaveLength(0);
  });

  it('writes after 250 ms of quiet and not before', () => {
    const storage = createSpyStorage();
    create(storage).schedule(DEMO_DATA);
    vi.advanceTimersByTime(249);
    expect(storage.callsOf('setItem')).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(storage.callsOf('setItem')).toHaveLength(1);
  });

  it('restarts the quiet timer on every schedule', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    controller.schedule(dataWithTariff(1));
    vi.advanceTimersByTime(200);
    controller.schedule(dataWithTariff(2));
    vi.advanceTimersByTime(200);
    expect(storage.callsOf('setItem')).toHaveLength(0);
    vi.advanceTimersByTime(50);
    expect(storage.callsOf('setItem')).toHaveLength(1);
  });

  it('counts the 1000 ms max-wait from the first pending change and is not reset by later ones', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    controller.schedule(dataWithTariff(0)); // t = 0, max-wait due at 1000
    for (let step = 1; step <= 4; step += 1) {
      vi.advanceTimersByTime(200);
      controller.schedule(dataWithTariff(step)); // t = 200..800, quiet timer keeps restarting
    }
    vi.advanceTimersByTime(199); // t = 999
    expect(storage.callsOf('setItem')).toHaveLength(0);
    vi.advanceTimersByTime(1); // t = 1000
    expect(storage.callsOf('setItem')).toHaveLength(1);
  });

  it('writes the latest data when the max-wait expires', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    for (let step = 0; step <= 4; step += 1) {
      controller.schedule(dataWithTariff(step)); // t = 0, 200, ..., 800
      vi.advanceTimersByTime(200);
    }
    // t = 1000: the max-wait timer set at t = 0 fires; the latest data is tariff 4.
    // (The quiet timer set at t = 800 is due at 1050 and has not fired.)
    expect(storage.callsOf('setItem')).toHaveLength(1);
    const outcome = createSnapshotRepository(storage).read();
    expect(outcome.kind === 'valid' && outcome.snapshot.settings.tariffPerKwh).toBe(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timers after a write', () => {
    const controller = create(new MemoryStorage());
    controller.schedule(DEMO_DATA);
    controller.schedule(dataWithTariff(3));
    expect(vi.getTimerCount()).toBe(2);
    vi.advanceTimersByTime(250);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('flush writes immediately without waiting and clears the timers', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    controller.schedule(DEMO_DATA);
    controller.flush();
    expect(storage.callsOf('setItem')).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('flush with nothing pending writes nothing and starts no timer', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    controller.flush();
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not write twice after a successful write, flush or elapsed timers', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    controller.schedule(DEMO_DATA);
    controller.flush();
    controller.flush();
    vi.advanceTimersByTime(5000);
    controller.flush();
    expect(storage.callsOf('setItem')).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stamps the write with the clock time (20.2)', () => {
    const storage = new MemoryStorage();
    const controller = create(storage);
    controller.schedule(DEMO_DATA);
    controller.flush();
    const outcome = createSnapshotRepository(storage).read();
    expect(outcome.kind === 'valid' && outcome.snapshot.lastModified).toBe(CLOCK_ISO);
  });
});

describe('Property 35: Coalesced writes store the last state', () => {
  // Feature: plugwise, Property 35: Coalesced writes store the last state
  // **Validates: Requirements 20.1, 20.7**
  it('stores exactly the last scheduled data after one debounce period, in one write', () => {
    let runs = 0;
    fc.assert(
      fc.property(
        fc.array(arbPersistedData, { minLength: 1, maxLength: 6 }),
        fc.integer({ min: 0, max: 100 }),
        (sequence, gapMs) => {
          runs += 1;
          const storage = createSpyStorage();
          const controller = create(storage);
          sequence.forEach((data, index) => {
            controller.schedule(data);
            // Less than the 250 ms quiet period between changes, total below the max-wait.
            if (index < sequence.length - 1) vi.advanceTimersByTime(gapMs);
          });
          expect(storage.callsOf('setItem')).toHaveLength(0);
          vi.advanceTimersByTime(250);
          const last = sequence[sequence.length - 1];
          if (last === undefined) throw new Error('sequence is never empty');
          const writes = storage.callsOf('setItem');
          expect(writes).toHaveLength(1);
          const outcome = createSnapshotRepository(storage).read();
          expect(outcome.kind).toBe('valid');
          if (outcome.kind !== 'valid') return;
          expect(outcome.snapshot).toStrictEqual(buildSnapshot(last, CLOCK_ISO));
          expect(outcome.snapshot.appliances).toEqual(last.appliances);
          expect(controller.getState().status).toBe('ok');
          expect(vi.getTimerCount()).toBe(0);
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
  });
});

describe('write failures (20.5, 20.8)', () => {
  it('keeps the old snapshot and the pending data, and does not retry on its own', () => {
    const oldRaw = new MemoryStorage();
    const seed = create(oldRaw);
    seed.schedule(dataWithTariff(1));
    seed.flush();
    const previous = oldRaw.peek(SNAPSHOT_STORAGE_KEY);
    expect(previous).not.toBeNull();

    const storage = createThrowingStorage(
      { methods: ['setItem'] },
      { [SNAPSHOT_STORAGE_KEY]: previous ?? '' }
    );
    const controller = create(storage);
    controller.schedule(dataWithTariff(2));
    vi.advanceTimersByTime(250);
    expect(controller.getState().status).toBe('failing');
    expect(storage.callsOf('setItem')).toHaveLength(1);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(previous);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(60_000);
    expect(storage.callsOf('setItem')).toHaveLength(1);
    expect(controller.getState().status).toBe('failing');
  });

  it('keeps failing across another failed write and recovers on the next successful flush', () => {
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const controller = create(storage);
    controller.schedule(dataWithTariff(1));
    vi.advanceTimersByTime(250);
    expect(controller.getState().status).toBe('failing');

    controller.schedule(dataWithTariff(2));
    vi.advanceTimersByTime(250);
    expect(controller.getState().status).toBe('failing');
    expect(controller.getState().status !== 'ok').toBe(true);
    expect(storage.callsOf('setItem')).toHaveLength(2);

    storage.failOn = null;
    controller.flush(); // pending (tariff 2) was retained
    expect(controller.getState().status).toBe('ok');
    expect(controller.getState().status !== 'ok').toBe(false);
    const outcome = createSnapshotRepository(storage).read();
    expect(outcome.kind === 'valid' && outcome.snapshot.settings.tariffPerKwh).toBe(2);
  });

  it('retries with the next schedule and succeeds', () => {
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const controller = create(storage);
    controller.schedule(dataWithTariff(1));
    vi.advanceTimersByTime(250);
    storage.failOn = null;
    controller.schedule(dataWithTariff(3));
    vi.advanceTimersByTime(250);
    expect(controller.getState().status).toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops notifying a listener after it unsubscribes', () => {
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const controller = create(storage);
    let notifications = 0;
    const unsubscribe = controller.subscribe(() => {
      notifications += 1;
    });
    unsubscribe();
    controller.schedule(DEMO_DATA);
    controller.flush();
    expect(controller.getState().status).toBe('failing');
    expect(notifications).toBe(0);
  });

  it('never attempts a write when storage is unavailable', () => {
    const storage = createSpyStorage();
    const controller = create(storage, 'unavailable');
    controller.schedule(DEMO_DATA);
    controller.flush();
    vi.advanceTimersByTime(5000);
    expect(storage.calls).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('flushes the initial pending Demo_Data left by a failed startup write', () => {
    const storage = createSpyStorage();
    const controller = createPersistenceController({
      repository: createSnapshotRepository(storage),
      storage,
      clock,
      timers: systemTimers,
      initialStatus: 'failing',
      initialRaw: null,
      host: createTestHost(),
      initialPending: DEMO_DATA,
    });
    expect(vi.getTimerCount()).toBe(0);
    controller.flush();
    expect(controller.getState().status).toBe('ok');
    const outcome = createSnapshotRepository(storage).read();
    expect(outcome.kind === 'valid' && outcome.snapshot.isDemoData).toBe(true);
    // A later schedule still behaves normally.
    controller.schedule(dataWithTariff(7));
    vi.advanceTimersByTime(250);
    expect(storage.callsOf('setItem')).toHaveLength(2);
  });
});

describe('window listeners', () => {
  interface FakeWindow {
    readonly win: Window;
    readonly added: string[];
    readonly fire: (type: string) => void;
    setVisibility(state: 'visible' | 'hidden'): void;
  }

  function fakeWindow(): FakeWindow {
    const added: string[] = [];
    const handlers = new Map<string, () => void>();
    const documentHandlers = new Map<string, () => void>();
    const document = {
      visibilityState: 'visible',
      addEventListener(type: string, handler: () => void) {
        added.push(type);
        documentHandlers.set(type, handler);
      },
      removeEventListener(type: string, handler: () => void) {
        if (documentHandlers.get(type) === handler) documentHandlers.delete(type);
      },
    };
    const fake = {
      document,
      addEventListener(type: string, handler: () => void) {
        added.push(type);
        handlers.set(type, handler);
      },
      removeEventListener(type: string, handler: () => void) {
        if (handlers.get(type) === handler) handlers.delete(type);
      },
    };
    return {
      // The fake implements only the members attachWindowListeners uses.
      win: fake as unknown as Window,
      added,
      // `visibilitychange` is fired on the document, every other event on the window.
      fire: (type) => (type === 'visibilitychange' ? documentHandlers : handlers).get(type)?.(),
      setVisibility: (state) => {
        document.visibilityState = state;
      },
    };
  }
  it('flushes on pagehide', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    const fake = fakeWindow();
    controller.attachWindowListeners(fake.win);
    controller.schedule(DEMO_DATA);
    fake.fire('pagehide');
    expect(storage.callsOf('setItem')).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('flushes on visibilitychange only when hidden', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    const fake = fakeWindow();
    controller.attachWindowListeners(fake.win);
    controller.schedule(DEMO_DATA);
    fake.setVisibility('visible');
    fake.fire('visibilitychange');
    expect(storage.callsOf('setItem')).toHaveLength(0);
    fake.setVisibility('hidden');
    fake.fire('visibilitychange');
    expect(storage.callsOf('setItem')).toHaveLength(1);
  });

  it('adds pagehide, visibilitychange, storage and pageshow', () => {
    const fake = fakeWindow();
    create(new MemoryStorage()).attachWindowListeners(fake.win);
    expect([...fake.added].sort()).toEqual(['pagehide', 'pageshow', 'storage', 'visibilitychange']);
  });

  it('does not flush on later events after cleanup', () => {
    const storage = createSpyStorage();
    const controller = create(storage);
    const fake = fakeWindow();
    const cleanup = controller.attachWindowListeners(fake.win);
    controller.schedule(DEMO_DATA);
    cleanup();
    fake.setVisibility('hidden');
    fake.fire('pagehide');
    fake.fire('visibilitychange');
    expect(storage.callsOf('setItem')).toHaveLength(0);
  });
});

/**
 * Task 18.3 SMOKE tests only: each proves one new cross-tab behavior runs. The full conflict suite
 * (design §13.4) and Property 47 belong to Tasks 18.4 and 18.6 and are not written here.
 */
describe('cross-tab smoke tests (Task 18.3)', () => {
  const OTHER_TAB_ISO = '2025-06-01T00:00:00.000Z';
  const rawOfData = (data: PersistedData): string =>
    serializeSnapshot(buildSnapshot(data, OTHER_TAB_ISO));
  const BACKUP_KEY = SNAPSHOT_BACKUP_STORAGE_KEY;

  /** An event target standing in for `window`: only the members the controller reads. */
  function fakeBrowser(storage: StorageLike) {
    const documentTarget = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const target = Object.assign(new EventTarget(), { document: documentTarget });
    // `visibilitychange` goes to the document, every other event to the window.
    const dispatch = (type: string, fields: Record<string, unknown>): void => {
      const eventTarget = type === 'visibilitychange' ? documentTarget : target;
      eventTarget.dispatchEvent(Object.assign(new Event(type), fields));
    };
    return {
      // The fake implements only the members attachWindowListeners uses.
      win: target as unknown as Window,
      storageEvent: (key: string | null, area: unknown = storage) =>
        dispatch('storage', { key, storageArea: area }),
      dispatch,
      setVisibility: (state: 'visible' | 'hidden') => {
        documentTarget.visibilityState = state;
      },
      documentTarget,
    };
  }

  function setup(options: { stored?: string; unsaved?: boolean } = {}) {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [BACKUP_KEY] },
      options.stored === undefined ? {} : { [SNAPSHOT_STORAGE_KEY]: options.stored }
    );
    storage.failOn = null;
    const host = createTestHost({ unsaved: options.unsaved ?? false });
    const controller = create(storage, 'ok', host);
    const browser = fakeBrowser(storage);
    controller.attachWindowListeners(browser.win);
    return { storage, host, controller, browser };
  }

  const snapshotWrites = (storage: SpyStorage) =>
    storage.callsForKey(SNAPSHOT_STORAGE_KEY).filter((call) => call.method === 'setItem');

  it('storage event without an Unsaved_Change loads the foreign value once, writes nothing', () => {
    const { storage, host, controller, browser } = setup({ stored: rawOfData(DEMO_DATA) });
    const foreign = dataWithTariff(9);
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(foreign));
    storage.clearCalls();
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    expect(host.applied).toHaveLength(1);
    expect(host.applied[0]?.notice).toBe('updatedInAnotherTab');
    expect(host.applied[0]?.data.settings.tariffPerKwh).toBe(9);
    expect(controller.getState().conflict).toBeNull();
    expect(storage.callsOf('setItem')).toHaveLength(0);
    // lastKnownRaw now matches the stored value, so a later local change writes normally.
    controller.schedule(dataWithTariff(3));
    vi.advanceTimersByTime(250);
    expect(snapshotWrites(storage)).toHaveLength(1);
    expect(controller.getState().conflict).toBeNull();
  });

  it('storage event enters a conflict for valid-with-unsaved, unreadable and removed values', () => {
    const base = rawOfData(DEMO_DATA);
    const unsaved = setup({ stored: base, unsaved: true });
    unsaved.storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
    unsaved.browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    expect(unsaved.controller.getState().conflict?.incoming.kind).toBe('valid');
    expect(unsaved.host.applied).toHaveLength(0);

    const unreadable = setup({ stored: base });
    unreadable.storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{not json');
    unreadable.browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    expect(unreadable.controller.getState().conflict?.incoming).toEqual({
      kind: 'unreadable',
      raw: '{not json',
    });

    const removed = setup({ stored: base });
    removed.storage.inner.removeItem(SNAPSHOT_STORAGE_KEY);
    removed.browser.storageEvent(null);
    expect(removed.controller.getState().conflict?.incoming).toEqual({ kind: 'removed' });
    expect(removed.host.applied).toHaveLength(0);
  });

  it('ignores storage events for another key or another storage area', () => {
    const { storage, host, controller, browser } = setup({ stored: rawOfData(DEMO_DATA) });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{not json');
    browser.storageEvent('other-key');
    browser.storageEvent(SNAPSHOT_STORAGE_KEY, new MemoryStorage());
    expect(controller.getState().conflict).toBeNull();
    expect(host.applied).toHaveLength(0);
  });

  it('writes nothing during a conflict and keeps the newest incoming value', () => {
    const { storage, controller, browser } = setup({ stored: rawOfData(DEMO_DATA), unsaved: true });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{not json');
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    const second = rawOfData(dataWithTariff(5));
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, second);
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    expect(controller.getState().conflict?.incoming.kind).toBe('valid');
    storage.clearCalls();
    controller.schedule(dataWithTariff(2));
    vi.advanceTimersByTime(5000);
    controller.flush();
    browser.dispatch('pagehide', {});
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(second);
  });

  it('compares the stored value with lastKnownRaw before every write (40.7)', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawOfData(DEMO_DATA) });
    const controller = create(storage);
    const foreign = rawOfData(dataWithTariff(9));
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, foreign);
    storage.clearCalls();
    controller.schedule(dataWithTariff(2));
    vi.advanceTimersByTime(250);
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(foreign);
    expect(controller.getState().conflict?.incoming.kind).toBe('valid');
  });

  it('checks on visible and on persisted pageshow, but not on a non-persisted pageshow', () => {
    const { storage, host, controller, browser } = setup({ stored: rawOfData(DEMO_DATA) });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
    browser.dispatch('pageshow', { persisted: false });
    expect(host.applied).toHaveLength(0);
    browser.dispatch('pageshow', { persisted: true });
    expect(host.applied).toHaveLength(1);
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(8)));
    browser.dispatch('visibilitychange', {});
    expect(host.applied).toHaveLength(2);
    expect(controller.getState().conflict).toBeNull();
  });

  it('loadLatest re-reads the stored value, loads it atomically and ends the conflict', () => {
    const { storage, host, controller, browser } = setup({
      stored: rawOfData(DEMO_DATA),
      unsaved: true,
    });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    controller.schedule(dataWithTariff(2));
    const newest = rawOfData(dataWithTariff(7));
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, newest);
    storage.clearCalls();
    controller.loadLatest();
    expect(host.applied).toHaveLength(1);
    expect(host.applied[0]?.data.settings.tariffPerKwh).toBe(7);
    expect(controller.getState().conflict).toBeNull();
    controller.flush();
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(newest);
  });

  it('loadLatest over an unreadable value backs it up, then loads and stores Demo_Data', () => {
    const { storage, host, controller, browser } = setup({
      stored: rawOfData(DEMO_DATA),
      unsaved: true,
    });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{not json');
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    storage.clearCalls();
    controller.loadLatest();
    expect(storage.peek(BACKUP_KEY)).toBe('{not json');
    expect(host.applied[0]?.notice).toBe('unreadableDataBackedUp');
    expect(host.applied[0]?.data.isDemoData).toBe(true);
    const order = storage.callsOf('setItem').map((call) => call.key);
    expect(order).toEqual([BACKUP_KEY, SNAPSHOT_STORAGE_KEY]);
    expect(controller.getState()).toEqual({ status: 'ok', conflict: null });
  });

  it('loadLatest with a failing backup leaves everything in place and suspends persistence', () => {
    const { storage, host, controller, browser } = setup({
      stored: rawOfData(DEMO_DATA),
      unsaved: true,
    });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{not json');
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    storage.failOn = { methods: ['setItem'], keys: [BACKUP_KEY] };
    storage.clearCalls();
    controller.loadLatest();
    expect(controller.getState().conflict?.notice).toBe('backupFailed');
    expect(host.applied).toHaveLength(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe('{not json');
    expect(storage.peek(BACKUP_KEY)).toBeNull();
    controller.schedule(dataWithTariff(2));
    vi.advanceTimersByTime(5000);
    controller.flush();
    browser.dispatch('pagehide', {});
    expect(snapshotWrites(storage)).toHaveLength(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe('{not json');
  });

  it('replaceSavedDataWithThisTab writes this tab immediately and ends the conflict', () => {
    const own = dataWithTariff(4);
    const { storage, host, controller, browser } = setup({
      stored: rawOfData(DEMO_DATA),
      unsaved: true,
    });
    host.data = own;
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    const outcome = controller.replaceSavedDataWithThisTab();
    expect(outcome.ok).toBe(true);
    expect(controller.getState()).toEqual({ status: 'ok', conflict: null });
    const stored = createSnapshotRepository(storage).read();
    expect(stored.kind === 'valid' && stored.snapshot.settings.tariffPerKwh).toBe(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('replaceSavedDataWithThisTab with a failing backup returns backupFailed and writes nothing', () => {
    const { storage, controller, browser } = setup({ stored: rawOfData(DEMO_DATA), unsaved: true });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{not json');
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    storage.failOn = { methods: ['setItem'], keys: [BACKUP_KEY] };
    storage.clearCalls();
    expect(controller.replaceSavedDataWithThisTab()).toEqual({ ok: false, reason: 'backupFailed' });
    expect(controller.getState().conflict?.notice).toBe('backupFailed');
    expect(snapshotWrites(storage)).toHaveLength(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe('{not json');
  });

  it('handles visibilitychange only on the document and removes it from the document', () => {
    const { storage, host, controller, browser } = setup({ stored: rawOfData(DEMO_DATA) });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
    // An event on the window is not a visibilitychange for this controller.
    browser.win.dispatchEvent(new Event('visibilitychange'));
    expect(host.applied).toHaveLength(0);
    browser.documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(host.applied).toHaveLength(1);
    expect(controller.getState().conflict).toBeNull();
  });
  it('cleanup removes the document listener as well as the window listeners', () => {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [BACKUP_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: rawOfData(DEMO_DATA) }
    );
    storage.failOn = null;
    const host = createTestHost();
    const controller = create(storage, 'ok', host);
    const browser = fakeBrowser(storage);
    const cleanup = controller.attachWindowListeners(browser.win);
    cleanup();
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
    browser.dispatch('visibilitychange', {});
    browser.storageEvent(SNAPSHOT_STORAGE_KEY);
    browser.dispatch('pageshow', { persisted: true });
    expect(host.applied).toHaveLength(0);
  });
});

/**
 * Task 18.4: cross-tab conflict tests (design §7.10, §7.10.1, §13.4; requirements 40.1 to 40.8,
 * 40.11, 37.13(e)). Normal session only. The "other tab" writes through `storage.inner`, which
 * records nothing, so every recorded call on `storage` belongs to this tab's controller.
 */
describe('cross-tab conflicts (Task 18.4)', () => {
  const OTHER_TAB_ISO = '2025-06-01T00:00:00.000Z';
  const BACKUP_KEY = SNAPSHOT_BACKUP_STORAGE_KEY;
  const UNREADABLE = '{not json';
  const rawOfData = (data: PersistedData): string =>
    serializeSnapshot(buildSnapshot(data, OTHER_TAB_ISO));
  const BASE_RAW = rawOfData(DEMO_DATA);
  const BACKUP_FAILS = { methods: ['setItem'], keys: [BACKUP_KEY] } as const;
  const SNAPSHOT_WRITE_FAILS = { methods: ['setItem'], keys: [SNAPSHOT_STORAGE_KEY] } as const;

  /** `visibilitychange` goes to the document, every other event to the window. */
  function createBrowser(storage: StorageLike) {
    const documentTarget = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const target = Object.assign(new EventTarget(), { document: documentTarget });
    const dispatch = (type: string, fields: Record<string, unknown> = {}): void => {
      const eventTarget = type === 'visibilitychange' ? documentTarget : target;
      eventTarget.dispatchEvent(Object.assign(new Event(type), fields));
    };
    return {
      // The fake implements only the members attachWindowListeners uses.
      win: target as unknown as Window,
      documentTarget,
      target,
      dispatch,
      storageEvent: (
        key: string | null,
        area: unknown = storage,
        extra: Record<string, unknown> = {}
      ) => dispatch('storage', { key, storageArea: area, ...extra }),
      setVisibility: (state: 'visible' | 'hidden') => {
        documentTarget.visibilityState = state;
      },
    };
  }

  function harness(options: { stored?: string | null; unsaved?: boolean } = {}) {
    const stored = options.stored === undefined ? BASE_RAW : options.stored;
    const storage = createThrowingStorage(
      null,
      stored === null ? {} : { [SNAPSHOT_STORAGE_KEY]: stored }
    );
    const host = createTestHost({ unsaved: options.unsaved ?? false });
    const controller = create(storage, 'ok', host);
    const browser = createBrowser(storage);
    controller.attachWindowListeners(browser.win);
    storage.clearCalls();
    const other = (raw: string | null): void => {
      if (raw === null) storage.inner.removeItem(SNAPSHOT_STORAGE_KEY);
      else storage.inner.setItem(SNAPSHOT_STORAGE_KEY, raw);
    };
    return {
      storage,
      host,
      controller,
      browser,
      /** Another tab changes the stored value and the browser fires the event. */
      externalWrite(raw: string | null) {
        other(raw);
        browser.storageEvent(raw === null ? null : SNAPSHOT_STORAGE_KEY);
      },
      /** Another tab changes the stored value and this tab misses the event. */
      silentWrite: other,
      conflict: () => controller.getState().conflict,
    };
  }
  type Harness = ReturnType<typeof harness>;

  let current: Harness | null = null;
  const start = (options: Parameters<typeof harness>[0] = {}): Harness => {
    current = harness(options);
    return current;
  };
  afterEach(() => {
    // Invariant of every failure and conflict path: nothing is ever removed (12).
    if (current !== null) expect(current.storage.callsOf('removeItem')).toHaveLength(0);
    current = null;
  });

  /** setItem calls that reached storage, including the attempts that threw when `attempts`. */
  const sets = (h: Harness, key?: string, attempts = false) =>
    h.storage
      .callsOf('setItem')
      .filter((call) => (key === undefined || call.key === key) && (attempts || !call.threw));

  /** Every trigger that could write: change, timers, flush, pagehide and the visibility events. */
  function fireEveryTrigger(h: Harness, tariff = 2): void {
    h.controller.schedule(dataWithTariff(tariff));
    vi.advanceTimersByTime(5000);
    h.controller.flush();
    h.browser.dispatch('pagehide');
    h.browser.setVisibility('hidden');
    h.browser.dispatch('visibilitychange');
    h.browser.setVisibility('visible');
    h.browser.dispatch('visibilitychange');
    h.browser.dispatch('pageshow', { persisted: true });
  }

  describe('40.2 external valid value without an Unsaved_Change', () => {
    it('loads it atomically once, writes nothing, updates lastKnownRaw and shows the notice', () => {
      const h = start();
      const foreign = rawOfData(dataWithTariff(9));
      h.externalWrite(foreign);
      expect(h.host.applied).toHaveLength(1);
      expect(h.host.applied[0]?.notice).toBe('updatedInAnotherTab');
      expect(UPDATED_IN_ANOTHER_TAB_MESSAGE).toBe('Data was updated in another tab.');
      expect(h.host.applied[0]?.data.settings.tariffPerKwh).toBe(9);
      expect(h.conflict()).toBeNull();
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
      // lastKnownRaw is the foreign raw: a repeated event does not load again, a local write passes.
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY);
      expect(h.host.applied).toHaveLength(1);
      h.controller.schedule(dataWithTariff(3));
      vi.advanceTimersByTime(250);
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(1);
      expect(h.conflict()).toBeNull();
    });

    it('treats this tab’s own unwritten pending data as an Unsaved_Change', () => {
      const h = start();
      h.controller.schedule(dataWithTariff(2));
      h.externalWrite(rawOfData(dataWithTariff(9)));
      expect(h.host.applied).toHaveLength(0);
      expect(h.conflict()?.incoming.kind).toBe('valid');
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('40.3 conflict entry', () => {
    const cases: readonly {
      readonly name: string;
      readonly unsaved: boolean;
      readonly raw: string | null;
      readonly expected: 'valid' | 'unreadable' | 'removed';
      readonly viaClear?: boolean;
    }[] = [
      {
        name: 'valid with an Unsaved_Change',
        unsaved: true,
        raw: rawOfData(dataWithTariff(9)),
        expected: 'valid',
      },
      {
        name: 'unreadable without an Unsaved_Change',
        unsaved: false,
        raw: UNREADABLE,
        expected: 'unreadable',
      },
      {
        name: 'unreadable with an Unsaved_Change',
        unsaved: true,
        raw: UNREADABLE,
        expected: 'unreadable',
      },
      {
        name: 'removed key without an Unsaved_Change',
        unsaved: false,
        raw: null,
        expected: 'removed',
      },
      { name: 'removed key with an Unsaved_Change', unsaved: true, raw: null, expected: 'removed' },
      {
        name: 'storage clear (key null) without an Unsaved_Change',
        unsaved: false,
        raw: null,
        expected: 'removed',
        viaClear: true,
      },
    ];
    it.each(cases)('$name keeps data and sets incoming', ({ unsaved, raw, expected, viaClear }) => {
      const h = start({ unsaved });
      const before = h.host.data;
      h.controller.schedule(dataWithTariff(2));
      expect(vi.getTimerCount()).toBe(2);
      if (raw === null && viaClear !== true) {
        h.silentWrite(null);
        h.browser.storageEvent(SNAPSHOT_STORAGE_KEY); // key removal: the event names the key
      } else {
        h.externalWrite(raw);
      }
      const conflict = h.conflict();
      expect(conflict?.notice).toBeNull();
      if (expected === 'removed') expect(conflict?.incoming).toEqual({ kind: 'removed' });
      else expect(conflict?.incoming).toMatchObject({ kind: expected, raw });
      expect(h.host.applied).toHaveLength(0);
      expect(h.host.data).toBe(before);
      expect(h.controller.getState().status).toBe('ok');
      // The armed timers are cancelled and nothing was written or removed.
      expect(vi.getTimerCount()).toBe(0);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
    });

    it('keeps pending data as an Unsaved_Change: a later valid value is not auto-loaded', () => {
      const h = start();
      h.controller.schedule(dataWithTariff(2)); // pending, host reports no other unsaved source
      h.externalWrite(rawOfData(dataWithTariff(9)));
      expect(h.conflict()?.incoming.kind).toBe('valid');
      expect(h.host.applied).toHaveLength(0);
    });
  });

  describe('repeated external changes (40.8)', () => {
    it('replaces incoming with the newest value each time and never loads', () => {
      const h = start({ unsaved: true });
      const values: (string | null)[] = [
        UNREADABLE,
        rawOfData(dataWithTariff(5)),
        null,
        rawOfData(dataWithTariff(6)),
      ];
      for (const value of values) {
        h.externalWrite(value);
        const incoming = h.conflict()?.incoming;
        if (value === null) expect(incoming).toEqual({ kind: 'removed' });
        else expect(incoming).toMatchObject({ raw: value });
      }
      expect(h.conflict()?.incoming.kind).toBe('valid');
      expect(h.host.applied).toHaveLength(0);
    });

    it('does not notify again for an identical foreign value', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      let notifications = 0;
      h.controller.subscribe(() => {
        notifications += 1;
      });
      const before = h.controller.getState();
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY);
      h.browser.dispatch('pageshow', { persisted: true });
      expect(notifications).toBe(0);
      expect(h.controller.getState()).toBe(before);
    });
  });

  describe('40.6 nothing is written during a conflict', () => {
    const triggers: readonly {
      readonly name: string;
      readonly run: (h: Harness) => void;
    }[] = [
      { name: 'schedule', run: (h) => h.controller.schedule(dataWithTariff(2)) },
      {
        name: 'timers advanced well past 250 and 1000 ms',
        run: (h) => {
          h.controller.schedule(dataWithTariff(2));
          vi.advanceTimersByTime(250);
          vi.advanceTimersByTime(5000);
        },
      },
      {
        name: 'flush',
        run: (h) => {
          h.controller.schedule(dataWithTariff(2));
          h.controller.flush();
        },
      },
      { name: 'pagehide', run: (h) => h.browser.dispatch('pagehide') },
      {
        name: 'visibilitychange hidden',
        run: (h) => {
          h.controller.schedule(dataWithTariff(2));
          h.browser.setVisibility('hidden');
          h.browser.dispatch('visibilitychange');
        },
      },
      { name: 'visibilitychange visible', run: (h) => h.browser.dispatch('visibilitychange') },
      {
        name: 'pageshow persisted',
        run: (h) => h.browser.dispatch('pageshow', { persisted: true }),
      },
    ];
    it.each(triggers)('$name performs no setItem on either key', ({ run }) => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.clearCalls();
      run(h);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
      expect(sets(h, BACKUP_KEY, true)).toHaveLength(0);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.conflict()?.incoming).toMatchObject({ kind: 'unreadable', raw: UNREADABLE });
      expect(vi.getTimerCount()).toBe(0);
    });

    it('keeps accepting in-memory changes: schedule arms no timer and the conflict stays', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      for (let tariff = 1; tariff <= 3; tariff += 1) {
        h.controller.schedule(dataWithTariff(tariff));
        expect(vi.getTimerCount()).toBe(0);
      }
      vi.advanceTimersByTime(10_000);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.conflict()).not.toBeNull();
      // The only way out writes this tab's latest in-memory data (40.5).
      h.host.data = dataWithTariff(3);
      expect(h.controller.replaceSavedDataWithThisTab().ok).toBe(true);
      const stored = createSnapshotRepository(h.storage).read();
      expect(stored.kind === 'valid' && stored.snapshot.settings.tariffPerKwh).toBe(3);
    });
  });

  describe('40.4 loadLatest', () => {
    it('loads a valid stored value in one update and resumes persistence', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      const newest = rawOfData(dataWithTariff(7));
      h.silentWrite(newest);
      h.storage.clearCalls();
      h.controller.loadLatest();
      expect(h.host.applied).toHaveLength(1);
      expect(h.host.applied[0]).toMatchObject({ notice: null });
      expect(h.host.applied[0]?.data.settings.tariffPerKwh).toBe(7);
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      // lastKnownRaw is `newest`, so the next local change writes without a new conflict.
      h.controller.schedule(dataWithTariff(8));
      vi.advanceTimersByTime(250);
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(1);
      expect(h.conflict()).toBeNull();
    });

    it('loads and writes Demo_Data when no value is stored', () => {
      const h = start({ unsaved: true });
      h.externalWrite(null);
      h.storage.clearCalls();
      h.controller.loadLatest();
      expect(h.host.applied).toHaveLength(1);
      expect(h.host.applied[0]).toMatchObject({ data: DEMO_DATA, notice: null });
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(1);
      expect(sets(h, BACKUP_KEY, true)).toHaveLength(0);
      const stored = createSnapshotRepository(h.storage).read();
      expect(stored.kind === 'valid' && stored.snapshot.isDemoData).toBe(true);
      h.controller.schedule(dataWithTariff(4));
      vi.advanceTimersByTime(250);
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(2);
      expect(h.conflict()).toBeNull();
    });

    it('keeps the Demo_Data write pending when it fails, then retries without a new conflict', () => {
      const h = start({ unsaved: true });
      h.externalWrite(null);
      h.storage.failOn = SNAPSHOT_WRITE_FAILS;
      h.controller.loadLatest();
      expect(h.host.applied).toHaveLength(1);
      expect(h.controller.getState()).toEqual({ status: 'failing', conflict: null });
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBeNull();
      h.storage.failOn = null;
      h.controller.flush();
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      const stored = createSnapshotRepository(h.storage).read();
      expect(stored.kind === 'valid' && stored.snapshot.isDemoData).toBe(true);
    });

    it('backs up an unreadable value before any other write, then loads Demo_Data', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.clearCalls();
      h.controller.loadLatest();
      expect(h.storage.callsOf('setItem').map((call) => call.key)).toEqual([
        BACKUP_KEY,
        SNAPSHOT_STORAGE_KEY,
      ]);
      expect(h.storage.callsOf('setItem')[0]?.value).toBe(UNREADABLE);
      expect(h.storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
      expect(h.host.applied[0]).toMatchObject({
        data: DEMO_DATA,
        notice: 'unreadableDataBackedUp',
      });
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      h.controller.schedule(dataWithTariff(4));
      vi.advanceTimersByTime(250);
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(2);
    });

    it('with a failing backup leaves the stored value, writes nothing and suspends persistence', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      h.storage.clearCalls();
      h.controller.loadLatest();
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
      expect(h.host.applied).toHaveLength(0);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.storage.peek(BACKUP_KEY)).toBeNull();
      expect(sets(h, undefined, true).map((call) => call.key)).toEqual([BACKUP_KEY]);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
      fireEveryTrigger(h);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
    });

    it('does nothing when the stored value cannot be read, and works once it can', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = { methods: ['getItem'], keys: [SNAPSHOT_STORAGE_KEY] };
      h.storage.clearCalls();
      const before = h.controller.getState();
      h.controller.loadLatest();
      expect(h.controller.getState()).toBe(before);
      expect(h.host.applied).toHaveLength(0);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      h.storage.failOn = null;
      h.controller.loadLatest();
      expect(h.conflict()).toBeNull();
      expect(h.host.applied).toHaveLength(1);
    });

    it('outside a conflict is a documented no-op that touches no storage', () => {
      const h = start();
      h.controller.loadLatest();
      expect(h.storage.calls).toHaveLength(0);
      expect(h.host.applied).toHaveLength(0);
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
    });
  });

  describe('40.5 replaceSavedDataWithThisTab', () => {
    it('writes this tab’s latest data immediately over a valid stored value', () => {
      const h = start({ unsaved: true });
      h.externalWrite(rawOfData(dataWithTariff(9)));
      h.host.data = dataWithTariff(4);
      h.storage.clearCalls();
      const outcome = h.controller.replaceSavedDataWithThisTab();
      expect(outcome.ok).toBe(true);
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      expect(sets(h).map((call) => call.key)).toEqual([SNAPSHOT_STORAGE_KEY]);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(outcome.ok ? outcome.raw : null);
      expect(vi.getTimerCount()).toBe(0);
      // lastKnownRaw is the written string: the next debounced write needs no new conflict.
      h.controller.schedule(dataWithTariff(5));
      vi.advanceTimersByTime(250);
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(2);
      expect(h.conflict()).toBeNull();
    });

    it('backs up an unreadable value first, then writes immediately', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.host.data = dataWithTariff(4);
      h.storage.clearCalls();
      expect(h.controller.replaceSavedDataWithThisTab().ok).toBe(true);
      expect(h.storage.callsOf('setItem').map((call) => call.key)).toEqual([
        BACKUP_KEY,
        SNAPSHOT_STORAGE_KEY,
      ]);
      expect(h.storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
    });

    it('writes without a backup when the stored value was removed', () => {
      const h = start({ unsaved: true });
      h.externalWrite(null);
      h.storage.clearCalls();
      expect(h.controller.replaceSavedDataWithThisTab().ok).toBe(true);
      expect(sets(h).map((call) => call.key)).toEqual([SNAPSHOT_STORAGE_KEY]);
      h.controller.schedule(dataWithTariff(5));
      vi.advanceTimersByTime(250);
      expect(h.conflict()).toBeNull();
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(2);
    });

    it('with a failing backup returns backupFailed and leaves everything in place', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      h.storage.clearCalls();
      expect(h.controller.replaceSavedDataWithThisTab()).toEqual({
        ok: false,
        reason: 'backupFailed',
      });
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
      expect(sets(h)).toHaveLength(0);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.storage.peek(BACKUP_KEY)).toBeNull();
      fireEveryTrigger(h);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
    });

    it('keeps the data pending when the write fails, and a retry does not re-conflict', () => {
      const h = start({ unsaved: true });
      h.externalWrite(rawOfData(dataWithTariff(9)));
      h.host.data = dataWithTariff(4);
      h.storage.failOn = SNAPSHOT_WRITE_FAILS;
      const outcome = h.controller.replaceSavedDataWithThisTab();
      expect(outcome).toEqual({ ok: false, reason: 'unavailable' });
      expect(h.controller.getState()).toEqual({ status: 'failing', conflict: null });
      h.storage.failOn = null;
      h.controller.flush();
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      const stored = createSnapshotRepository(h.storage).read();
      expect(stored.kind === 'valid' && stored.snapshot.settings.tariffPerKwh).toBe(4);
    });

    it('outside a conflict does nothing and reports a failed outcome', () => {
      const h = start();
      const before = h.controller.getState();
      expect(h.controller.replaceSavedDataWithThisTab()).toEqual({
        ok: false,
        reason: 'noConflict',
      });
      expect(h.storage.calls).toHaveLength(0);
      expect(h.controller.getState()).toBe(before);
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
    });

    it('a cancelled replace (never calling it) leaves everything unchanged', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.clearCalls();
      const before = h.controller.getState();
      fireEveryTrigger(h);
      expect(h.controller.getState()).toBe(before);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.storage.peek(BACKUP_KEY)).toBeNull();
    });

    it('outside a conflict performs no storage call, timer change or state change (OD-26)', () => {
      const h = start({ unsaved: true });
      h.controller.schedule(dataWithTariff(3));
      h.storage.clearCalls();
      const before = h.controller.getState();
      const timers = vi.getTimerCount();
      let notifications = 0;
      h.controller.subscribe(() => {
        notifications += 1;
      });
      expect(h.controller.replaceSavedDataWithThisTab()).toEqual({
        ok: false,
        reason: 'noConflict',
      });
      expect(h.storage.callsOf('getItem')).toHaveLength(0);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.storage.callsOf('removeItem')).toHaveLength(0);
      expect(h.storage.calls).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(timers);
      expect(h.controller.getState()).toBe(before);
      expect(notifications).toBe(0);
    });

    describe('with an unavailable fresh read (OD-27, OD-28)', () => {
      const READ_FAILS = { methods: ['getItem'] } as const;
      const FOREIGN = rawOfData(dataWithTariff(9));

      it('is rejected: nothing is written or removed and the conflict is untouched', () => {
        const h = start();
        h.controller.schedule(dataWithTariff(3));
        h.host.data = dataWithTariff(4);
        h.silentWrite(FOREIGN);
        vi.advanceTimersByTime(250);
        const before = h.controller.getState();
        expect(before.conflict).toMatchObject({ incoming: { kind: 'valid', raw: FOREIGN } });
        const dataBefore = h.host.getData();
        h.storage.clearCalls();
        let notifications = 0;
        h.controller.subscribe(() => {
          notifications += 1;
        });
        h.storage.failOn = READ_FAILS;
        const outcome = h.controller.replaceSavedDataWithThisTab();
        h.storage.failOn = null;
        expect(outcome).toEqual({ ok: false, reason: 'unavailable' });
        expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
        expect(sets(h, BACKUP_KEY, true)).toHaveLength(0);
        expect(h.storage.callsOf('setItem')).toHaveLength(0);
        expect(h.storage.callsOf('removeItem')).toHaveLength(0);
        expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(FOREIGN);
        expect(h.storage.peek(BACKUP_KEY)).toBeNull();
        expect(h.controller.getState()).toBe(before);
        expect(h.controller.getState().status).toBe('ok');
        expect(h.controller.getState().conflict?.incoming).toMatchObject({ raw: FOREIGN });
        expect(notifications).toBe(0);
        expect(h.host.getData()).toBe(dataBefore);
        expect(h.host.applied).toHaveLength(0);
        // Nothing writes in the conflict afterwards, and the state object is still the same.
        fireEveryTrigger(h);
        expect(h.storage.callsOf('setItem')).toHaveLength(0);
        expect(h.controller.getState()).toBe(before);
      });

      it('keeps a backupFailed notice and an unreadable incoming value unchanged', () => {
        const h = start({ unsaved: true });
        h.externalWrite(UNREADABLE);
        h.storage.failOn = BACKUP_FAILS;
        expect(h.controller.replaceSavedDataWithThisTab()).toEqual({
          ok: false,
          reason: 'backupFailed',
        });
        h.storage.failOn = null;
        const before = h.controller.getState();
        h.storage.clearCalls();
        h.storage.failOn = READ_FAILS;
        expect(h.controller.replaceSavedDataWithThisTab()).toEqual({
          ok: false,
          reason: 'unavailable',
        });
        h.storage.failOn = null;
        expect(h.controller.getState()).toBe(before);
        expect(h.controller.getState().conflict).toMatchObject({ notice: 'backupFailed' });
        expect(h.storage.callsOf('setItem')).toHaveLength(0);
        expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      });

      it('a later replace succeeds once the storage is readable again', () => {
        const h = start({ unsaved: true });
        h.externalWrite(FOREIGN);
        h.host.data = dataWithTariff(4);
        h.storage.failOn = READ_FAILS;
        expect(h.controller.replaceSavedDataWithThisTab().ok).toBe(false);
        h.storage.failOn = null;
        expect(h.controller.replaceSavedDataWithThisTab().ok).toBe(true);
        expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
        const stored = createSnapshotRepository(h.storage).read();
        expect(stored.kind === 'valid' && stored.snapshot.settings.tariffPerKwh).toBe(4);
      });
    });
  });

  describe('conflict notice reset (OD-25)', () => {
    function backupFailedConflict() {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      h.controller.loadLatest();
      h.storage.failOn = null;
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
      return h;
    }

    it('a newer different incoming value sets notice to null', () => {
      const h = backupFailedConflict();
      const next = rawOfData(dataWithTariff(7));
      h.externalWrite(next);
      expect(h.conflict()).toMatchObject({ notice: null, incoming: { kind: 'valid', raw: next } });
    });

    it('a different kind of incoming value (removed) also sets notice to null', () => {
      const h = backupFailedConflict();
      h.externalWrite(null);
      expect(h.conflict()).toEqual({ incoming: { kind: 'removed' }, notice: null });
    });

    it('an identical incoming value keeps the same state object and does not notify', () => {
      const h = backupFailedConflict();
      const before = h.controller.getState();
      let notifications = 0;
      h.controller.subscribe(() => {
        notifications += 1;
      });
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY);
      h.browser.dispatch('pageshow', { persisted: true });
      expect(h.controller.getState()).toBe(before);
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
      expect(notifications).toBe(0);
    });
  });

  describe('40.7 comparison before every write', () => {
    const foreignValues: readonly {
      readonly name: string;
      readonly raw: string | null;
      readonly kind: 'valid' | 'unreadable' | 'removed';
    }[] = [
      { name: 'valid', raw: rawOfData(dataWithTariff(9)), kind: 'valid' },
      { name: 'unreadable', raw: UNREADABLE, kind: 'unreadable' },
      { name: 'removed', raw: null, kind: 'removed' },
    ];

    it.each(foreignValues)('a $name foreign value stops the debounced write', ({ raw, kind }) => {
      const h = start();
      h.controller.schedule(dataWithTariff(2));
      h.silentWrite(raw);
      vi.advanceTimersByTime(250);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.conflict()?.incoming.kind).toBe(kind);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
      expect(h.host.applied).toHaveLength(0);
    });

    it.each(foreignValues)('a $name foreign value stops flush', ({ raw, kind }) => {
      const h = start();
      h.controller.schedule(dataWithTariff(2));
      h.silentWrite(raw);
      h.controller.flush();
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.conflict()?.incoming.kind).toBe(kind);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stops the first retry after a failed write when another tab wrote meanwhile', () => {
      const h = start();
      h.storage.failOn = SNAPSHOT_WRITE_FAILS;
      h.controller.schedule(dataWithTariff(2));
      vi.advanceTimersByTime(250);
      expect(h.controller.getState().status).toBe('failing');
      const foreign = rawOfData(dataWithTariff(9));
      h.silentWrite(foreign);
      h.storage.failOn = null;
      h.storage.clearCalls();
      h.controller.flush();
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
      expect(h.conflict()?.incoming).toMatchObject({ kind: 'valid', raw: foreign });
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(foreign);
    });

    it('lets the first retry after a failed write through when the stored value is unchanged', () => {
      const h = start();
      h.storage.failOn = SNAPSHOT_WRITE_FAILS;
      h.controller.schedule(dataWithTariff(2));
      vi.advanceTimersByTime(250);
      h.storage.failOn = null;
      h.controller.flush();
      expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(1);
    });

    it('updates lastKnownRaw after each successful write, so consecutive writes pass', () => {
      const h = start();
      h.controller.schedule(dataWithTariff(1));
      vi.advanceTimersByTime(250);
      h.controller.schedule(dataWithTariff(2));
      h.controller.flush();
      h.controller.schedule(dataWithTariff(3));
      vi.advanceTimersByTime(250);
      expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(3);
      expect(h.conflict()).toBeNull();
      const stored = createSnapshotRepository(h.storage).read();
      expect(stored.kind === 'valid' && stored.snapshot.settings.tariffPerKwh).toBe(3);
    });
  });

  describe('40.8 newest stored value, not the stale event', () => {
    it('loadLatest loads a value written after the last event', () => {
      const h = start({ unsaved: true });
      h.externalWrite(rawOfData(dataWithTariff(5)));
      h.silentWrite(rawOfData(dataWithTariff(6)));
      h.controller.loadLatest();
      expect(h.host.applied[0]?.data.settings.tariffPerKwh).toBe(6);
    });

    it('replace backs up the newest unreadable value, not the one the event reported', () => {
      const h = start({ unsaved: true });
      h.externalWrite(rawOfData(dataWithTariff(5)));
      h.silentWrite('{newer unreadable');
      expect(h.controller.replaceSavedDataWithThisTab().ok).toBe(true);
      expect(h.storage.peek(BACKUP_KEY)).toBe('{newer unreadable');
    });
  });

  describe('storage event filtering (40.1)', () => {
    it('ignores another key and another storage area', () => {
      const h = start();
      h.silentWrite(UNREADABLE);
      h.browser.storageEvent('plugwise:other');
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY, new MemoryStorage());
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY, null);
      expect(h.conflict()).toBeNull();
      expect(h.host.applied).toHaveLength(0);
      expect(h.storage.callsOf('getItem')).toHaveLength(0);
    });

    it('treats key === null as a possible change and re-reads the store', () => {
      const h = start();
      h.silentWrite(null);
      h.browser.storageEvent(null);
      expect(h.conflict()?.incoming).toEqual({ kind: 'removed' });
    });

    it('does nothing for key === null when the stored value did not change', () => {
      const h = start();
      h.browser.storageEvent(null);
      expect(h.conflict()).toBeNull();
      expect(h.host.applied).toHaveLength(0);
    });

    it('ignores an event that is not a StorageEvent', () => {
      const h = start();
      h.silentWrite(UNREADABLE);
      h.browser.dispatch('storage');
      expect(h.conflict()).toBeNull();
      expect(h.storage.callsOf('getItem')).toHaveLength(0);
    });

    it('ignores the event when the stored value cannot be read (21.7)', () => {
      const h = start();
      h.silentWrite(UNREADABLE);
      h.storage.failOn = { methods: ['getItem'], keys: [SNAPSHOT_STORAGE_KEY] };
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY);
      h.browser.dispatch('pageshow', { persisted: true });
      expect(h.conflict()).toBeNull();
      expect(h.host.applied).toHaveLength(0);
      expect(h.storage.callsOf('setItem')).toHaveLength(0);
    });

    it('does not read or react when storage status is unavailable', () => {
      const storage = createSpyStorage();
      const host = createTestHost();
      const controller = create(storage, 'unavailable', host);
      const browser = createBrowser(storage);
      controller.attachWindowListeners(browser.win);
      storage.inner.setItem(SNAPSHOT_STORAGE_KEY, UNREADABLE);
      browser.storageEvent(SNAPSHOT_STORAGE_KEY);
      browser.dispatch('visibilitychange');
      expect(controller.getState()).toEqual({ status: 'unavailable', conflict: null });
      expect(storage.calls).toHaveLength(0);
      expect(host.applied).toHaveLength(0);
    });

    it('ignores the newValue of the event and uses the re-read stored value', () => {
      const h = start();
      h.silentWrite(rawOfData(dataWithTariff(9)));
      h.browser.storageEvent(SNAPSHOT_STORAGE_KEY, h.storage, { newValue: UNREADABLE });
      expect(h.conflict()).toBeNull();
      expect(h.host.applied).toHaveLength(1);
      expect(h.host.applied[0]?.data.settings.tariffPerKwh).toBe(9);
    });
  });

  describe('listener registration (OD-22)', () => {
    it('adds storage, pagehide and pageshow to the window and visibilitychange to the document', () => {
      const storage = createThrowingStorage(null, { [SNAPSHOT_STORAGE_KEY]: BASE_RAW });
      const host = createTestHost();
      const controller = create(storage, 'ok', host);
      const browser = createBrowser(storage);
      const winAdd = vi.spyOn(browser.target, 'addEventListener');
      const winRemove = vi.spyOn(browser.target, 'removeEventListener');
      const docAdd = vi.spyOn(browser.documentTarget, 'addEventListener');
      const docRemove = vi.spyOn(browser.documentTarget, 'removeEventListener');
      const cleanup = controller.attachWindowListeners(browser.win);
      expect(winAdd.mock.calls.map(([type]) => type).sort()).toEqual([
        'pagehide',
        'pageshow',
        'storage',
      ]);
      expect(docAdd.mock.calls.map(([type]) => type)).toEqual(['visibilitychange']);
      expect(winRemove).not.toHaveBeenCalled();
      expect(docRemove).not.toHaveBeenCalled();
      cleanup();
      // Each listener is removed from the same target it was added to, with the same handler.
      for (const [type, handler] of winAdd.mock.calls) {
        expect(winRemove).toHaveBeenCalledWith(type, handler);
      }
      for (const [type, handler] of docAdd.mock.calls) {
        expect(docRemove).toHaveBeenCalledWith(type, handler);
      }
      expect(winRemove).toHaveBeenCalledTimes(3);
      expect(docRemove).toHaveBeenCalledTimes(1);
      // After cleanup no event reaches the controller.
      controller.schedule(dataWithTariff(2));
      storage.inner.setItem(SNAPSHOT_STORAGE_KEY, rawOfData(dataWithTariff(9)));
      storage.clearCalls();
      browser.dispatch('pagehide');
      browser.setVisibility('hidden');
      browser.dispatch('visibilitychange');
      browser.storageEvent(SNAPSHOT_STORAGE_KEY);
      browser.dispatch('pageshow', { persisted: true });
      expect(storage.calls).toHaveLength(0);
      expect(host.applied).toHaveLength(0);
      expect(controller.getState().conflict).toBeNull();
    });
  });

  describe('mid-session backup failure (37.13(e), D-26)', () => {
    type Action = (h: Harness) => unknown;
    const actions: readonly { readonly name: string; readonly run: Action }[] = [
      { name: 'loadLatest', run: (h) => h.controller.loadLatest() },
      { name: 'confirmed replace', run: (h) => h.controller.replaceSavedDataWithThisTab() },
    ];

    it.each(actions)('$name keeps the conflict unresolved and suspends persistence', ({ run }) => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      h.storage.clearCalls();
      run(h);
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.storage.peek(BACKUP_KEY)).toBeNull();
      expect(sets(h)).toHaveLength(0);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
      expect(h.host.applied).toHaveLength(0);
      fireEveryTrigger(h);
      expect(sets(h, SNAPSHOT_STORAGE_KEY, true)).toHaveLength(0);
      expect(h.storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
      expect(h.conflict()).toMatchObject({ notice: 'backupFailed' });
    });

    it.each(actions)('$name creates no lock state on the controller', ({ run }) => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      run(h);
      expect(Object.keys(h.controller.getState()).sort()).toEqual(['conflict', 'status']);
      expect(Object.keys(h.conflict() ?? {}).sort()).toEqual(['incoming', 'notice']);
      expect(h.controller.getState().status).toBe('ok');
      expect(Object.keys(h.controller).filter((key) => /lock|canExport/i.test(key))).toEqual([]);
    });

    it('a second failed backup keeps the same state object and notice', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      h.controller.loadLatest();
      const first = h.controller.getState();
      expect(h.controller.replaceSavedDataWithThisTab()).toEqual({
        ok: false,
        reason: 'backupFailed',
      });
      h.controller.loadLatest();
      expect(h.controller.getState()).toBe(first);
    });

    it('canExport is a domain function: true for valid in-memory data, false for invalid data', () => {
      const h = start({ unsaved: true });
      h.externalWrite(UNREADABLE);
      h.storage.failOn = BACKUP_FAILS;
      h.controller.loadLatest();
      expect(canExport(h.host.data)).toBe(true);
      const invalid: PersistedData = {
        ...DEMO_DATA,
        settings: { ...DEMO_DATA.settings, tariffPerKwh: -1 },
      };
      expect(canExport(invalid)).toBe(false);
    });

    it.each(actions)(
      'a later successful $name clears the notice and ends the conflict',
      ({ run }) => {
        const h = start({ unsaved: true });
        h.externalWrite(UNREADABLE);
        h.storage.failOn = BACKUP_FAILS;
        run(h);
        expect(h.conflict()?.notice).toBe('backupFailed');
        h.storage.failOn = null;
        run(h);
        expect(h.controller.getState()).toEqual({ status: 'ok', conflict: null });
        expect(h.storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
        expect(sets(h, SNAPSHOT_STORAGE_KEY)).toHaveLength(1);
      }
    );
  });
});
