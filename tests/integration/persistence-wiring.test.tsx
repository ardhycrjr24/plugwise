/**
 * Persistence wiring in the application layer (Task 18.5; design §2.3, §6.2, §7.5, §7.10.1, §7.11;
 * requirements 20.1, 20.5, 20.8, 40.1, 40.9, 21.11). Uses the real `createPersistenceController`
 * with the storage doubles of `tests/support`; locked sessions are tested by their absence of a
 * controller, never with a fake one.
 */
import { StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppStateProvider } from '@/app/contexts';
import type { SessionPersistence } from '@/app/contexts/session-persistence';
import {
  BACKUP_FAILED_EXPORT_MESSAGE,
  CROSS_TAB_CONFLICT_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  announcementForExternalLoad,
  usePersistenceAnnouncements,
  usePersistenceHostBinding,
  usePersistenceStatus,
  usePersistenceSync,
  usePersistenceWindowListeners,
  type Announce,
} from '@/app/hooks';
import { useAppDispatch } from '@/app/hooks/use-app-dispatch';
import { createLateBoundPersistenceHost } from '@/app/persistence-host';
import { createInitialState } from '@/app/state/initial-state';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { serializeSnapshot, buildSnapshot } from '@/domain/serialization/snapshot';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  UPDATED_IN_ANOTHER_TAB_MESSAGE,
  createPersistenceController,
  systemTimers,
  type ExternalLoadNotice,
  type PersistenceController,
  type StorageStatus,
} from '@/services/persistence-controller';
import { createThrowingStorage } from '../support/memory-storage';

const NOW = '2025-03-04T05:06:07.000Z';
const clock = (): Date => new Date(NOW);
const FIRST_ID = DEMO_DATA.appliances[0]!.id;
const EXTRA = { ...DEMO_DATA.appliances[0]!, id: 'extra-1', name: 'Extra appliance' };
const OTHER_TAB_DATA: PersistedData = { ...DEMO_DATA, appliances: [DEMO_DATA.appliances[0]!] };
const OTHER_TAB_RAW = serializeSnapshot(buildSnapshot(OTHER_TAB_DATA, '2025-03-04T09:00:00.000Z'));

interface Options {
  readonly strict?: boolean;
  readonly status?: StorageStatus;
  readonly onNotice?: (notice: ExternalLoadNotice) => void;
  readonly announce?: Announce;
}

function setup(mode: 'normal' | 'locked' | 'none', options: Options = {}) {
  const storage = createThrowingStorage(null);
  createSnapshotRepository(storage).write(DEMO_DATA, NOW);
  const initialRaw = storage.peek(SNAPSHOT_STORAGE_KEY);
  const binding = createLateBoundPersistenceHost();
  const controller = createPersistenceController({
    repository: createSnapshotRepository(storage),
    storage,
    clock,
    timers: systemTimers,
    initialStatus: options.status ?? 'ok',
    initialRaw,
    host: binding.host,
  });
  const session: SessionPersistence | null =
    mode === 'normal'
      ? { mode: 'normal', controller }
      : mode === 'locked'
        ? { mode: 'locked' }
        : null;
  const announce = options.announce;
  const wrapper = ({ children }: { children: ReactNode }) => {
    const provider = (
      <AppStateProvider
        initialState={createInitialState(DEMO_DATA, mode === 'locked' ? 'sessionLocked' : 'normal')}
        persistence={mode === 'normal' ? controller : null}
      >
        {children}
      </AppStateProvider>
    );
    return options.strict === true ? <StrictMode>{provider}</StrictMode> : provider;
  };
  const rendered = renderHook(
    () => {
      usePersistenceSync(session);
      usePersistenceWindowListeners(session);
      usePersistenceHostBinding(binding, options.onNotice);
      if (announce !== undefined) usePersistenceAnnouncements(announce);
      return { dispatch: useAppDispatch(), status: usePersistenceStatus() };
    },
    { wrapper }
  );
  return { ...rendered, storage, controller, binding, initialRaw };
}

/** The `storage` event a foreign tab causes; jsdom cannot build one with a custom storage area. */
function storageEventFor(storageArea: unknown): Event {
  return Object.assign(new Event('storage'), { key: SNAPSHOT_STORAGE_KEY, storageArea });
}

function snapshotWrites(storage: ReturnType<typeof createThrowingStorage>): number {
  return storage.callsOf('setItem').filter((call) => call.key === SNAPSHOT_STORAGE_KEY).length;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('usePersistenceSync', () => {
  it('schedules once per local data change and the controller writes it after the quiet period', () => {
    const { result, controller, storage } = setup('normal');
    const schedule = vi.spyOn(controller, 'schedule');
    storage.clearCalls();
    act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule.mock.calls[0]![0].appliances).toHaveLength(DEMO_DATA.appliances.length + 1);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(snapshotWrites(storage)).toBe(1);
  });

  it('writes nothing at startup, also under StrictMode', () => {
    const { storage } = setup('normal', { strict: true });
    // The one snapshot write is the test's own seed; startup data is never scheduled.
    expect(snapshotWrites(storage)).toBe(1);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    window.dispatchEvent(new Event('pagehide'));
    expect(snapshotWrites(storage)).toBe(1);
  });

  it('does not schedule Working_Scenario-only changes, though the reducer marks them local', () => {
    const { result, controller } = setup('normal');
    const schedule = vi.spyOn(controller, 'schedule');
    act(() =>
      result.current.dispatch({
        type: 'workingExclusionSet',
        applianceId: FIRST_ID,
        isExcluded: true,
      })
    );
    expect(schedule).not.toHaveBeenCalled();
  });

  it('does not schedule external loads, nor a later Working_Scenario change after one', () => {
    const { result, controller } = setup('normal');
    const schedule = vi.spyOn(controller, 'schedule');
    act(() =>
      result.current.dispatch({ type: 'dataReplaced', data: OTHER_TAB_DATA, origin: 'external' })
    );
    act(() =>
      result.current.dispatch({
        type: 'workingExclusionSet',
        applianceId: FIRST_ID,
        isExcluded: true,
      })
    );
    expect(schedule).not.toHaveBeenCalled();
  });

  it('schedules a local replacement (import or reset)', () => {
    const { result, controller } = setup('normal');
    const schedule = vi.spyOn(controller, 'schedule');
    act(() =>
      result.current.dispatch({ type: 'dataReplaced', data: OTHER_TAB_DATA, origin: 'local' })
    );
    expect(schedule).toHaveBeenCalledWith(OTHER_TAB_DATA);
  });

  it('does not schedule twice for one change under StrictMode', () => {
    const { result, controller } = setup('normal', { strict: true });
    const schedule = vi.spyOn(controller, 'schedule');
    act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it.each(['locked', 'none'] as const)(
    'does nothing in a %s session: no write, no controller call, no listener',
    (mode) => {
      const addWindow = vi.spyOn(window, 'addEventListener');
      const addDocument = vi.spyOn(document, 'addEventListener');
      const { result, controller, storage } = setup(mode);
      const schedule = vi.spyOn(controller, 'schedule');
      storage.clearCalls();
      act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      window.dispatchEvent(new Event('pagehide'));
      expect(schedule).not.toHaveBeenCalled();
      expect(storage.calls).toEqual([]);
      const types = [...addWindow.mock.calls, ...addDocument.mock.calls].map((call) => call[0]);
      expect(types).not.toContain('pagehide');
      expect(types).not.toContain('storage');
      expect(types).not.toContain('pageshow');
      expect(types).not.toContain('visibilitychange');
    }
  );
});

describe('usePersistenceWindowListeners', () => {
  interface ListenerSpy {
    readonly mock: { readonly calls: readonly (readonly unknown[])[] };
  }
  function netListeners(add: ListenerSpy, remove: ListenerSpy, type: string): number {
    const count = (spy: ListenerSpy): number =>
      spy.mock.calls.filter((call) => call[0] === type).length;
    return count(add) - count(remove);
  }

  it('leaves exactly one active set under StrictMode and removes it on unmount', () => {
    const addWindow = vi.spyOn(window, 'addEventListener');
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    const addDocument = vi.spyOn(document, 'addEventListener');
    const removeDocument = vi.spyOn(document, 'removeEventListener');
    const { unmount, result, storage } = setup('normal', { strict: true });
    for (const type of ['pagehide', 'storage', 'pageshow']) {
      expect(netListeners(addWindow, removeWindow, type)).toBe(1);
    }
    expect(netListeners(addDocument, removeDocument, 'visibilitychange')).toBe(1);
    // The one set is live: a pagehide flushes the pending local change exactly once.
    act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
    storage.clearCalls();
    window.dispatchEvent(new Event('pagehide'));
    expect(snapshotWrites(storage)).toBe(1);
    unmount();
    for (const type of ['pagehide', 'storage', 'pageshow']) {
      expect(netListeners(addWindow, removeWindow, type)).toBe(0);
    }
    expect(netListeners(addDocument, removeDocument, 'visibilitychange')).toBe(0);
  });
});

describe('usePersistenceStatus', () => {
  it('is null without a status store', () => {
    const { result } = setup('locked');
    expect(result.current.status).toBeNull();
  });

  it('follows the controller through subscribe and keeps a stable snapshot', () => {
    const { result, controller, storage, rerender } = setup('normal');
    const first = result.current.status;
    expect(first).toBe(controller.getState());
    rerender();
    expect(result.current.status).toBe(first);
    // Another tab writes; this tab then has an Unsaved_Change, so its write becomes a conflict.
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, OTHER_TAB_RAW);
    act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current.status?.conflict?.incoming.kind).toBe('valid');
    expect(result.current.status).toBe(controller.getState());
    const conflict = result.current.status;
    rerender();
    expect(result.current.status).toBe(conflict);
  });
});

describe('usePersistenceHostBinding', () => {
  it('getData returns the latest committed data, not the mount-time snapshot', () => {
    const { result, binding } = setup('normal');
    expect(binding.host.getData()).toBe(DEMO_DATA);
    act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
    expect(binding.host.getData().appliances).toHaveLength(DEMO_DATA.appliances.length + 1);
    act(() => result.current.dispatch({ type: 'applianceDeleted', id: EXTRA.id }));
    expect(binding.host.getData().appliances).toHaveLength(DEMO_DATA.appliances.length);
  });

  it('hasUnsavedChanges reads the existing registry (Working_Scenario source)', () => {
    const { result, binding } = setup('normal');
    expect(binding.host.hasUnsavedChanges()).toBe(false);
    act(() =>
      result.current.dispatch({
        type: 'workingOverrideSet',
        applianceId: FIRST_ID,
        field: 'hoursPerDay',
        value: DEMO_DATA.appliances[0]!.hoursPerDay + 1,
        baselineValue: DEMO_DATA.appliances[0]!.hoursPerDay,
      })
    );
    expect(binding.host.hasUnsavedChanges()).toBe(true);
  });

  it('is unbound after unmount and only one binding survives StrictMode', () => {
    const { binding, unmount } = setup('normal', { strict: true });
    expect(binding.host.getData()).toBe(DEMO_DATA);
    unmount();
    expect(() => binding.host.getData()).toThrow(/before the application was mounted/);
    expect(binding.host.hasUnsavedChanges()).toBe(true);
    expect(() => binding.host.applyExternalData(DEMO_DATA, null)).toThrow();
  });

  it('a late cleanup does not unbind a newer binding', () => {
    const binding = createLateBoundPersistenceHost();
    const first = {
      hasUnsavedChanges: () => false,
      getData: () => DEMO_DATA,
      applyExternalData: vi.fn(),
    };
    const second = { ...first, getData: () => OTHER_TAB_DATA };
    const unbindFirst = binding.bind(first);
    binding.bind(second);
    unbindFirst();
    expect(binding.host.getData()).toBe(OTHER_TAB_DATA);
  });

  it('applyExternalData replaces data with origin external, resets the Working_Scenario and reports the notice', () => {
    const onNotice = vi.fn();
    const { result, binding, controller } = setup('normal', { onNotice });
    const schedule = vi.spyOn(controller, 'schedule');
    act(() =>
      result.current.dispatch({
        type: 'workingOverrideSet',
        applianceId: FIRST_ID,
        field: 'hoursPerDay',
        value: DEMO_DATA.appliances[0]!.hoursPerDay + 1,
        baselineValue: DEMO_DATA.appliances[0]!.hoursPerDay,
      })
    );
    expect(binding.host.hasUnsavedChanges()).toBe(true);
    act(() => binding.host.applyExternalData(OTHER_TAB_DATA, 'updatedInAnotherTab'));
    expect(binding.host.getData()).toBe(OTHER_TAB_DATA);
    expect(binding.host.hasUnsavedChanges()).toBe(false);
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('updatedInAnotherTab');
    expect(schedule).not.toHaveBeenCalled();
    act(() => binding.host.applyExternalData(DEMO_DATA, null));
    expect(onNotice).toHaveBeenCalledTimes(1);
  });

  it('a value loaded from another tab through the controller is never written back (no echo)', () => {
    const onNotice = vi.fn();
    const { binding, controller, storage } = setup('normal', { onNotice, strict: true });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, OTHER_TAB_RAW);
    storage.clearCalls();
    act(() => {
      window.dispatchEvent(storageEventFor(storage));
    });
    expect(binding.host.getData().appliances).toHaveLength(1);
    expect(onNotice).toHaveBeenCalledExactlyOnceWith('updatedInAnotherTab');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    window.dispatchEvent(new Event('pagehide'));
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(OTHER_TAB_RAW);
    expect(controller.getState().conflict).toBeNull();
  });
});

describe('usePersistenceAnnouncements', () => {
  it('announces the persistence warning once when the status starts failing', () => {
    const announce = vi.fn<Announce>();
    const { rerender } = setup('normal', { announce, status: 'failing', strict: true });
    rerender();
    expect(announce).toHaveBeenCalledExactlyOnceWith(PERSISTENCE_WARNING_MESSAGE, 'assertive');
  });

  it('announces nothing in a healthy normal session or without a controller', () => {
    const normal = vi.fn<Announce>();
    setup('normal', { announce: normal });
    const locked = vi.fn<Announce>();
    setup('locked', { announce: locked });
    expect(normal).not.toHaveBeenCalled();
    expect(locked).not.toHaveBeenCalled();
  });

  it('announces the conflict banner once and the backup failure once', () => {
    const announce = vi.fn<Announce>();
    const { result, controller, storage, rerender } = setup('normal', { announce, strict: true });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, 'not json');
    act(() => result.current.dispatch({ type: 'applianceAdded', appliance: EXTRA }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    rerender();
    expect(announce).toHaveBeenCalledExactlyOnceWith(CROSS_TAB_CONFLICT_MESSAGE, 'assertive');
    storage.failOn = { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] };
    act(() => controller.loadLatest());
    rerender();
    expect(controller.getState().conflict?.notice).toBe('backupFailed');
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(BACKUP_FAILED_EXPORT_MESSAGE, 'assertive');
  });
});

describe('announcementForExternalLoad', () => {
  it('maps the cross-tab notice to a polite announcement and has no text for the 21.4 notice yet', () => {
    expect(announcementForExternalLoad('updatedInAnotherTab')).toEqual({
      message: UPDATED_IN_ANOTHER_TAB_MESSAGE,
      politeness: 'polite',
    });
    expect(announcementForExternalLoad('unreadableDataBackedUp')).toBeNull();
  });
});

describe('PersistenceController type', () => {
  it('the real controller satisfies the provider status store', () => {
    const { controller } = setup('normal');
    const store: PersistenceController = controller;
    expect(store.getState().status).toBe('ok');
  });
});
