/**
 * Task 22.5 (part 2): cross-tab behaviour of a normal session through the real app root
 * (requirements 40.1–40.10, 37.13(e); D-19, D-26). `renderApp` mounts the same `App` as `main.tsx`
 * in StrictMode, with an injected spy storage and manual controller timers. Another tab is
 * simulated by changing the injected storage directly (which records nothing) and delivering a
 * `storage` event on `window`.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  BACKUP_FAILED_EXPORT_MESSAGE,
  BACKUP_FAILED_MESSAGE,
  CROSS_TAB_CONFLICT_MESSAGE,
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  UNREADABLE_DATA_BACKED_UP_MESSAGE,
  usePersistenceHostBinding,
  usePersistenceWindowListeners,
} from '@/app/hooks';
import { createLateBoundPersistenceHost } from '@/app/persistence-host';
import { AppShell } from '@/components/layout/app-shell';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  UPDATED_IN_ANOTHER_TAB_MESSAGE,
  createPersistenceController,
  type PersistenceController,
} from '@/services/persistence-controller';
import {
  PAGES,
  announcementCount,
  announcements,
  createManualTimers,
  dispatchLifecycleEvents,
  dispatchPageHide,
  dispatchStorageEvent,
  dispatchVisibilityChange,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { createThrowingStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';
import { renderWithProviders } from '../support/render-with-providers';

guardConsole();

const KEY = SNAPSHOT_STORAGE_KEY;
const BACKUP_KEY = SNAPSHOT_BACKUP_STORAGE_KEY;
const SENTINEL = 'SENTINEL-secret-22-5';
const UNREADABLE = `not json ${SENTINEL}`;
const UNREADABLE_NEWER = `also not json ${SENTINEL}-newer`;
const REPLACE_BUTTON = "Replace saved data with this tab's version";

const KETTLE = {
  id: 'ext-kettle',
  name: 'Kettle',
  category: 'Kitchen',
  powerWatts: 1500,
  hoursPerDay: 1,
  daysPerPeriod: 30,
  quantity: 1,
} as const;
const TOASTER = { ...KETTLE, id: 'ext-toaster', name: 'Toaster', powerWatts: 900 } as const;
const LOCAL_RAW = rawSnapshotOf(DEMO_DATA, '2025-03-04T05:00:00.000Z');
const EXTERNAL_DATA: PersistedData = { ...DEMO_DATA, appliances: [KETTLE], isDemoData: false };
const EXTERNAL_RAW = rawSnapshotOf(EXTERNAL_DATA, '2025-03-04T09:00:00.000Z');
const NEWER_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: [KETTLE, TOASTER],
  isDemoData: false,
};
const NEWER_RAW = rawSnapshotOf(NEWER_DATA, '2025-03-04T10:00:00.000Z');
/** Fails the snapshot check, so `canExport` is false (22.5 canExport=false case). */
const INVALID_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: [{ ...DEMO_DATA.appliances[0]!, powerWatts: -1 }],
};

type Storage = ReturnType<typeof createThrowingStorage>;

/** Another tab changes the stored value (`null` removes it), then the event reaches this tab. */
function otherTabStores(storage: Storage, raw: string | null): void {
  if (raw === null) storage.inner.removeItem(KEY);
  else storage.inner.setItem(KEY, raw);
  dispatchStorageEvent(storage);
}

function conflictRegion(): HTMLElement {
  return screen.getByRole('region', { name: 'Data changed in another tab' });
}

function isConflictShown(): boolean {
  return screen.queryByRole('region', { name: 'Data changed in another tab' }) !== null;
}

function noticeBannerCount(message: string): number {
  return screen.queryAllByText(message).filter((el) => el.closest('[data-tone]') !== null).length;
}

function successfulWrites(storage: Storage) {
  return storage.callsOf('setItem').filter((call) => !call.threw);
}

/** A tab with a stored snapshot; `dirty` also makes a local change that is still unwritten. */
async function startTab(options: { dirty: boolean; hash?: string } = { dirty: false }) {
  const user = userEvent.setup();
  const storage = createThrowingStorage(null, { [KEY]: LOCAL_RAW });
  const manual = createManualTimers();
  const view = renderApp({ storage, hash: options.hash ?? '#/appliances', timers: manual.timers });
  if (options.dirty) {
    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    expect(manual.pendingCount).toBeGreaterThan(0);
  }
  storage.clearCalls();
  return { user, storage, manual, view };
}

async function expectSingleConflictAnnouncement(): Promise<void> {
  await waitFor(() => {
    expect(announcementCount('live-assertive', CROSS_TAB_CONFLICT_MESSAGE)).toBe(1);
  });
  await settleAnnouncements();
  expect(announcements('live-assertive')).toEqual([CROSS_TAB_CONFLICT_MESSAGE]);
}

describe('another tab changes the data, no Unsaved_Change (40.2, 40.9)', () => {
  it('loads a valid value silently with the notice, one polite announcement and no write', async () => {
    const { storage, manual } = await startTab();
    otherTabStores(storage, EXTERNAL_RAW);

    await waitFor(() => {
      expect(noticeBannerCount(UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBe(1);
    });
    expect(isConflictShown()).toBe(false);
    expect(screen.getByRole('button', { name: 'Duplicate Kettle' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Duplicate AC' })).toBeNull();
    await waitFor(() => {
      expect(announcementCount('live-polite', UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-polite', UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBe(1);
    expect(announcements('live-assertive')).toEqual([]);

    manual.runAll();
    dispatchLifecycleEvents();
    // Loaded data is never written back (40.2, D-26): no write, no rewrite of the stored value.
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(KEY)).toBe(EXTERNAL_RAW);
    expect(manual.pendingCount).toBe(0);
  });

  it.each([
    ['an unreadable value', (storage: Storage) => otherTabStores(storage, UNREADABLE)],
    ['a removed value (key null)', (storage: Storage) => otherTabStores(storage, null)],
    [
      'a cleared storage (event key null)',
      (storage: Storage) => {
        storage.inner.removeItem(KEY);
        dispatchStorageEvent(storage, null);
      },
    ],
  ])('shows the conflict banner on every page for %s', async (_name, change) => {
    const { storage } = await startTab();
    change(storage);

    for (const [hash, heading] of PAGES) {
      await goTo(hash, heading);
      const banner = conflictRegion();
      expect(within(banner).getByText(CROSS_TAB_CONFLICT_MESSAGE)).toBeVisible();
      expect(
        within(banner)
          .getAllByRole('button')
          .map((button) => button.textContent)
      ).toEqual(['Load latest data', REPLACE_BUTTON]);
    }
    await expectSingleConflictAnnouncement();
    expect(noticeBannerCount(UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBe(0);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });
});

describe('another tab changes the data, with an Unsaved_Change (40.3, 40.6, 40.9)', () => {
  it('shows the conflict banner on every page, announces it once and writes nothing', async () => {
    const { user, storage, manual } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);

    for (const [hash, heading] of PAGES) {
      await goTo(hash, heading);
      const banner = conflictRegion();
      expect(within(banner).getByText(CROSS_TAB_CONFLICT_MESSAGE)).toBeVisible();
      expect(within(banner).queryByRole('button', { name: /dismiss/i })).toBeNull();
      expect(
        within(banner)
          .getAllByRole('button')
          .map((button) => button.textContent)
      ).toEqual(['Load latest data', REPLACE_BUTTON]);
    }
    await expectSingleConflictAnnouncement();
    expect(noticeBannerCount(UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBe(0);

    // 40.6: no timer, pagehide, hidden tab or further local change writes during a conflict.
    manual.runAll();
    dispatchLifecycleEvents();
    await goTo('#/appliances', 'Appliances');
    await user.click(screen.getByRole('button', { name: 'Duplicate Laptop' }));
    manual.runAll();
    dispatchPageHide();
    dispatchVisibilityChange('hidden');
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(KEY)).toBe(EXTERNAL_RAW);
    expect(isConflictShown()).toBe(true);
    expect(announcements('live-assertive')).toEqual([CROSS_TAB_CONFLICT_MESSAGE]);
  });

  it('keeps the newest foreign value: "Load latest data" uses it, and nothing is announced twice', async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);
    otherTabStores(storage, NEWER_RAW);
    await expectSingleConflictAnnouncement();

    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));
    expect(isConflictShown()).toBe(false);
    expect(screen.getByRole('button', { name: 'Duplicate Toaster' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Duplicate Kettle' })).toBeVisible();
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(KEY)).toBe(NEWER_RAW);
  });

  it('replaces an earlier foreign value by a later unreadable one', async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);
    otherTabStores(storage, UNREADABLE_NEWER);
    await expectSingleConflictAnnouncement();

    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));
    // The backup holds the newest value, not the earlier valid one.
    expect(storage.peek(BACKUP_KEY)).toBe(UNREADABLE_NEWER);
    expect(isConflictShown()).toBe(false);
  });
});

describe('"Load latest data" (40.4)', () => {
  it('loads a valid stored value without writing', async () => {
    const { user, storage, manual } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);

    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));

    expect(isConflictShown()).toBe(false);
    expect(screen.getByRole('button', { name: 'Duplicate Kettle' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Duplicate AC' })).toBeNull();
    // This tab's unsaved change is dropped, not written (D-26).
    manual.runAll();
    dispatchPageHide();
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(KEY)).toBe(EXTERNAL_RAW);
  });

  it('loads Demo_Data and writes it when the stored value was removed', async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, null);

    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));

    expect(isConflictShown()).toBe(false);
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(3);
    const writes = storage.callsOf('setItem');
    expect(writes.map((call) => call.key)).toEqual([KEY]);
    expect(JSON.parse(writes[0]?.value ?? '{}').isDemoData).toBe(true);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });

  it('copies an unreadable stored value to the backup first, then loads Demo_Data', async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, UNREADABLE);

    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));

    expect(isConflictShown()).toBe(false);
    expect(storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
    expect(storage.callsOf('setItem').map((call) => call.key)).toEqual([BACKUP_KEY, KEY]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(3);
    // 21.4 applies to the data loaded this way.
    expect(noticeBannerCount(UNREADABLE_DATA_BACKED_UP_MESSAGE)).toBe(1);
  });
});

describe('"Replace saved data with this tab\'s version" (40.5)', () => {
  async function openReplaceDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(within(conflictRegion()).getByRole('button', { name: REPLACE_BUTTON }));
    return screen.getByRole('dialog', { name: "Replace saved data with this tab's version?" });
  }

  it('writes nothing when the dialog is cancelled', async () => {
    const { user, storage, manual } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);

    const dialog = await openReplaceDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isConflictShown()).toBe(true);
    manual.runAll();
    dispatchPageHide();
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(KEY)).toBe(EXTERNAL_RAW);
  });

  it('writes nothing when the dialog is closed with Escape', async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);

    await openReplaceDialog(user);
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isConflictShown()).toBe(true);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(KEY)).toBe(EXTERNAL_RAW);
  });

  it("writes this tab's data once on confirm and clears the conflict", async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, EXTERNAL_RAW);

    const dialog = await openReplaceDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Replace saved data' }));

    expect(isConflictShown()).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    const writes = storage.callsOf('setItem');
    expect(writes.map((call) => call.key)).toEqual([KEY]);
    expect(JSON.parse(writes[0]?.value ?? '{}').appliances).toHaveLength(4);
    // This tab's data stays on screen; the other tab's data is replaced, not loaded.
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Duplicate Kettle' })).toBeNull();
    expect(screen.queryByText(PERSISTENCE_WARNING_MESSAGE)).toBeNull();
  });

  it("copies an unreadable stored value to the backup before writing this tab's data", async () => {
    const { user, storage } = await startTab({ dirty: true });
    otherTabStores(storage, UNREADABLE);

    const dialog = await openReplaceDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Replace saved data' }));

    expect(isConflictShown()).toBe(false);
    expect(storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
    expect(storage.callsOf('setItem').map((call) => call.key)).toEqual([BACKUP_KEY, KEY]);
    expect(JSON.parse(storage.peek(KEY) ?? '{}').appliances).toHaveLength(4);
  });
});

describe('events that are not for this tab (40.1)', () => {
  it('ignores other keys, other storage areas and the backup key without reading storage', async () => {
    const { storage } = await startTab({ dirty: true });
    storage.inner.setItem(KEY, EXTERNAL_RAW);
    storage.clearCalls();

    dispatchStorageEvent(storage, 'plugwise:other');
    dispatchStorageEvent(storage, BACKUP_KEY);
    // The same key in another storage area (here jsdom's own localStorage).
    dispatchStorageEvent(window.localStorage, KEY);
    dispatchStorageEvent(null, KEY);
    await settleAnnouncements();

    expect(isConflictShown()).toBe(false);
    expect(noticeBannerCount(UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBe(0);
    expect(storage.calls).toEqual([]);
    expect(announcements('live-assertive')).toEqual([]);
  });
});

describe('window listeners (40.1)', () => {
  it('registers each listener once, and a conflict and its resolution add none', async () => {
    const adds = vi.spyOn(window, 'addEventListener');
    const removes = vi.spyOn(window, 'removeEventListener');
    const docAdds = vi.spyOn(document, 'addEventListener');
    const docRemoves = vi.spyOn(document, 'removeEventListener');
    const net = (type: string, add: typeof adds, remove: typeof removes): number =>
      add.mock.calls.filter(([t]) => t === type).length -
      remove.mock.calls.filter(([t]) => t === type).length;
    const total = (type: string): number =>
      adds.mock.calls.filter(([t]) => t === type).length +
      docAdds.mock.calls.filter(([t]) => t === type).length;
    const types = ['storage', 'pagehide', 'pageshow'];

    const { user, storage, view } = await startTab({ dirty: true });
    const afterMount = [...types, 'visibilitychange'].map(total);
    for (const type of types) expect(net(type, adds, removes)).toBe(1);
    expect(net('visibilitychange', docAdds, docRemoves)).toBe(1);

    otherTabStores(storage, EXTERNAL_RAW);
    for (const [hash, heading] of PAGES) await goTo(hash, heading);
    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));
    otherTabStores(storage, NEWER_RAW);
    await settleAnnouncements();

    expect([...types, 'visibilitychange'].map(total)).toEqual(afterMount);
    for (const type of types) expect(net(type, adds, removes)).toBe(1);
    expect(net('visibilitychange', docAdds, docRemoves)).toBe(1);

    view.unmount();
    for (const type of types) expect(net(type, adds, removes)).toBe(0);
    expect(net('visibilitychange', docAdds, docRemoves)).toBe(0);
  });
});

describe('mid-session backup failure over an unreadable stored value (40.4, 40.5, 37.13(e))', () => {
  async function startBackupFailure() {
    const tab = await startTab({ dirty: true });
    tab.storage.failOn = { methods: ['setItem'], keys: [BACKUP_KEY] };
    otherTabStores(tab.storage, UNREADABLE);
    await expectSingleConflictAnnouncement();
    tab.storage.clearCalls();
    return tab;
  }

  /** What 37.13(e) requires after a failed action; `message` is the exact 40.4 / 40.5 text. */
  async function expectUnresolvedBackupFailure(
    tab: Awaited<ReturnType<typeof startBackupFailure>>
  ) {
    const { user, storage, manual } = tab;
    const banner = conflictRegion();
    expect(within(banner).getByText(BACKUP_FAILED_EXPORT_MESSAGE)).toBeVisible();
    expect(within(banner).getByRole('button', { name: 'Export data' })).toBeVisible();
    // Conflict unresolved, both actions still offered, stored value byte-identical.
    expect(
      within(banner)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Load latest data', REPLACE_BUTTON, 'Export data']);
    expect(storage.peek(KEY)).toBe(UNREADABLE);
    expect(storage.peek(BACKUP_KEY)).toBeNull();
    // Nothing was written to either key and nothing was removed.
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('setItem').filter((call) => call.key === KEY)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);

    // Persistence is suspended: a later local change, timers, pagehide and a hidden tab write nothing.
    await goTo('#/appliances', 'Appliances');
    await user.click(screen.getByRole('button', { name: 'Duplicate Laptop' }));
    manual.runAll();
    dispatchPageHide();
    dispatchVisibilityChange('hidden');
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('setItem').filter((call) => call.key === KEY)).toEqual([]);
    expect(storage.peek(KEY)).toBe(UNREADABLE);
    expect(isConflictShown()).toBe(true);

    // It is not a Session_Lock: the app, the actions and the normal warning state are unchanged.
    expect(screen.queryByText(LOCKED_SESSION_MESSAGE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load Demo Data' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
    const notifications = screen.getByRole('region', { name: 'Notifications' });
    expect(within(notifications).queryByText(PERSISTENCE_WARNING_MESSAGE)).toBeNull();
    await settleAnnouncements();
    expect(announcementCount('live-assertive', BACKUP_FAILED_EXPORT_MESSAGE)).toBe(1);
    expect(announcementCount('live-assertive', CROSS_TAB_CONFLICT_MESSAGE)).toBe(1);
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(0);
  }

  it('uses the exact 40.4 / 40.5 wording', () => {
    expect(BACKUP_FAILED_EXPORT_MESSAGE).toBe(
      'Saved data could not be backed up, so it was left in place. Export your data to keep a copy.'
    );
    expect(BACKUP_FAILED_MESSAGE).toBe(
      'Saved data could not be backed up, so it was left in place.'
    );
  });

  it('"Load latest data" leaves everything in place, and a later success clears the notice', async () => {
    const tab = await startBackupFailure();
    await tab.user.click(
      within(conflictRegion()).getByRole('button', { name: 'Load latest data' })
    );
    await expectUnresolvedBackupFailure(tab);

    // The backup works again: the same action now backs up the value and ends the conflict.
    tab.storage.failOn = null;
    await tab.user.click(
      within(conflictRegion()).getByRole('button', { name: 'Load latest data' })
    );
    expect(isConflictShown()).toBe(false);
    expect(tab.storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
  });

  it('a confirmed replace leaves everything in place, and a later success clears the notice', async () => {
    const tab = await startBackupFailure();
    await tab.user.click(within(conflictRegion()).getByRole('button', { name: REPLACE_BUTTON }));
    await tab.user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace saved data' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    await expectUnresolvedBackupFailure(tab);

    tab.storage.failOn = null;
    await tab.user.click(within(conflictRegion()).getByRole('button', { name: REPLACE_BUTTON }));
    await tab.user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace saved data' })
    );
    expect(isConflictShown()).toBe(false);
    expect(tab.storage.peek(BACKUP_KEY)).toBe(UNREADABLE);
    expect(JSON.parse(tab.storage.peek(KEY) ?? '{}').appliances).toHaveLength(5);
  });
});

describe('backup failure when nothing can be exported (canExport = false, D-26)', () => {
  /**
   * The real controller and `AppShell` around in-memory data that fails the snapshot check, which
   * `renderApp` cannot produce because startup validates stored data.
   */
  function Harness({
    binding,
    controller,
  }: {
    binding: ReturnType<typeof createLateBoundPersistenceHost>;
    controller: PersistenceController;
  }) {
    usePersistenceHostBinding(binding);
    usePersistenceWindowListeners({ mode: 'normal', controller });
    return (
      <AppShell onExport={vi.fn()} notices={[]}>
        <h1>Page</h1>
      </AppShell>
    );
  }

  async function startInvalidDataConflict() {
    const user = userEvent.setup();
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [BACKUP_KEY] },
      { [KEY]: LOCAL_RAW }
    );
    const manual = createManualTimers();
    const binding = createLateBoundPersistenceHost();
    const controller = createPersistenceController({
      repository: createSnapshotRepository(storage),
      storage,
      clock: () => new Date('2025-03-04T05:06:07.000Z'),
      timers: manual.timers,
      initialStatus: 'ok',
      initialRaw: storage.peek(KEY),
      host: binding.host,
    });
    renderWithProviders(<Harness binding={binding} controller={controller} />, {
      data: INVALID_DATA,
      persistenceStore: controller,
    });
    // An Unsaved_Change of this tab, then another tab leaves an unreadable value.
    act(() => {
      controller.schedule(INVALID_DATA);
    });
    otherTabStores(storage, UNREADABLE);
    await waitFor(() => {
      expect(isConflictShown()).toBe(true);
    });
    storage.clearCalls();
    return { user, storage };
  }

  function expectNoExportOffer(banner: HTMLElement): void {
    expect(within(banner).getByText(BACKUP_FAILED_MESSAGE)).toBeVisible();
    expect(within(banner).queryByText(BACKUP_FAILED_EXPORT_MESSAGE)).toBeNull();
    expect(within(banner).queryByText(/Export your data to keep a copy\./)).toBeNull();
    expect(within(banner).queryByRole('button', { name: /export/i })).toBeNull();
    expect(within(banner).queryByRole('link', { name: /export/i })).toBeNull();
    // No element of the banner has "export" in its text or in its accessible name.
    expect(banner.textContent).not.toMatch(/export/i);
    for (const element of banner.querySelectorAll('*')) {
      for (const attribute of ['aria-label', 'title', 'aria-description', 'alt']) {
        expect(element.getAttribute(attribute) ?? '').not.toMatch(/export/i);
      }
    }
    expect(
      within(banner)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Load latest data', REPLACE_BUTTON]);
  }

  it('"Load latest data" shows the short message and no export action', async () => {
    const { user, storage } = await startInvalidDataConflict();
    await user.click(within(conflictRegion()).getByRole('button', { name: 'Load latest data' }));

    expect(isConflictShown()).toBe(true);
    expectNoExportOffer(conflictRegion());
    expect(storage.peek(KEY)).toBe(UNREADABLE);
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    await settleAnnouncements();
    expect(announcementCount('live-assertive', BACKUP_FAILED_MESSAGE)).toBe(1);
    expect(announcementCount('live-assertive', BACKUP_FAILED_EXPORT_MESSAGE)).toBe(0);
  });

  it('a confirmed replace shows the short message and no export action', async () => {
    const { user, storage } = await startInvalidDataConflict();
    await user.click(within(conflictRegion()).getByRole('button', { name: REPLACE_BUTTON }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace saved data' })
    );

    expect(isConflictShown()).toBe(true);
    expectNoExportOffer(conflictRegion());
    expect(storage.peek(KEY)).toBe(UNREADABLE);
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('setItem').filter((call) => call.key === KEY)).toEqual([]);
    expect(screen.queryByText(LOCKED_SESSION_MESSAGE)).toBeNull();
  });
});
