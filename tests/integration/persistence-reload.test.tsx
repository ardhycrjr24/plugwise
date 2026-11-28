/**
 * Task 22.5 (part 1): application-level persistence through the real app root (`renderApp` runs the
 * same `prepareApp` and `App` as `main.tsx`, in StrictMode). Reload from LocalStorage (20.3, 37.4),
 * the 20.5 / 20.8 write-failure warning, the 21.4 message, no backup controls (21.9), and the
 * storage-unavailable and locked-session announcements (33.8, 21.7, 21.10). Cross-tab behaviour is
 * in `cross-tab.test.tsx`.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  UNREADABLE_DATA_BACKED_UP_MESSAGE,
} from '@/app/hooks';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import type { Scenario } from '@/domain/models/scenario';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  PAGES,
  announcementCount,
  bannerContaining,
  controlNames,
  createManualTimers,
  dispatchLifecycleEvents,
  dispatchPageHide,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage, createThrowingStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

const RICE_COOKER: Appliance = {
  id: 'a-rice',
  name: 'Rice cooker',
  category: 'Kitchen',
  powerWatts: 800,
  hoursPerDay: 2,
  daysPerPeriod: 30,
  quantity: 1,
};
const FAN: Appliance = {
  id: 'a-fan',
  name: 'Fan',
  category: 'Cooling',
  powerWatts: 60,
  hoursPerDay: 10,
  daysPerPeriod: 30,
  quantity: 2,
};
const NIGHT_PLAN: Scenario = {
  id: 's-night',
  name: 'Night plan',
  description: 'Shorter cooking',
  applianceOverrides: { 'a-rice': { hoursPerDay: 1 } },
  createdAt: '2025-02-01T00:00:00.000Z',
};
/** 48 kWh + 36 kWh = 84 kWh, at Rp1.700 = Rp142.800. */
const STORED_DATA: PersistedData = {
  appliances: [RICE_COOKER, FAN],
  settings: { tariffPerKwh: 1700, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: [NIGHT_PLAN],
  isDemoData: false,
};
const STORED_RAW = rawSnapshotOf(STORED_DATA);
const UNREADABLE = '{not json';

function storedSnapshotOf(raw: string | null): { appliances: unknown[] } {
  return JSON.parse(raw ?? '{}') as { appliances: unknown[] };
}

/** The warning banner only; its text also sits in the live region for a few seconds. */
function isWarningShown(): boolean {
  const notifications = screen.getByRole('region', { name: 'Notifications' });
  return within(notifications).queryByText(PERSISTENCE_WARNING_MESSAGE) !== null;
}

function expectPersistenceWarning(options: { hasOtherDismissible?: boolean } = {}): HTMLElement {
  const banner = bannerContaining(PERSISTENCE_WARNING_MESSAGE);
  // No dismiss control, and "Export" is the only action of the banner (20.5).
  expect(within(banner).queryAllByRole('button')).toHaveLength(1);
  expect(within(banner).getByRole('button', { name: 'Export' })).toBeVisible();
  expect(within(banner).queryByRole('button', { name: /dismiss/i })).toBeNull();
  // Nowhere else on the page either, unless another message (21.4) legitimately has one.
  if (options.hasOtherDismissible !== true) {
    expect(screen.queryByRole('button', { name: /dismiss/i })).toBeNull();
  }
  return banner;
}

describe('reload from LocalStorage (20.3, 37.4)', () => {
  it('shows the stored Appliances, Settings and Scenarios, and writes nothing in a read-only session', async () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: STORED_RAW });
    const manual = createManualTimers();
    renderApp({ storage, hash: '#/dashboard', timers: manual.timers });

    expect(screen.getAllByText('84,00 kWh').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rp142.800').length).toBeGreaterThan(0);

    await goTo('#/appliances', 'Appliances');
    expect(screen.getByRole('button', { name: 'Duplicate Rice cooker' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Duplicate Fan' })).toBeVisible();

    await goTo('#/scenarios', 'Scenarios');
    expect(screen.getByText('Night plan')).toBeVisible();

    await goTo('#/settings', 'Settings');
    expect(screen.getByLabelText(/^Tariff/)).toHaveValue('1700');
    expect(screen.getByLabelText(/^Billing period/)).toHaveValue('30');

    // 21.8: stored data is loaded as it is, with no rewrite, timer, flush or backup.
    manual.runAll();
    dispatchLifecycleEvents();
    expect(manual.pendingCount).toBe(0);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(STORED_RAW);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
  });

  it('keeps a change across unmount and a second render from the same storage', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage();
    const first = createManualTimers();
    const view = renderApp({ storage, hash: '#/appliances', timers: first.timers });

    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    first.runAll();
    expect(storedSnapshotOf(storage.peek(SNAPSHOT_STORAGE_KEY)).appliances).toHaveLength(4);
    view.unmount();

    storage.clearCalls();
    const second = createManualTimers();
    renderApp({ storage, hash: '#/appliances', timers: second.timers });
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(4);

    await goTo('#/dashboard', 'Dashboard');
    // Demo_Data 138,60 kWh plus a copy of the AC (120 kWh, Rp180.000).
    expect(screen.getAllByText('258,60 kWh').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rp387.900').length).toBeGreaterThan(0);
    // Reading stored data neither rewrites it nor starts a timer.
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(second.pendingCount).toBe(0);
  });
});

describe('write failure warning (20.5, 20.8)', () => {
  it('shows the warning on every page, keeps it after timers and navigation, and removes it after a later successful write', async () => {
    const user = userEvent.setup();
    const storage = createThrowingStorage(null, { [SNAPSHOT_STORAGE_KEY]: STORED_RAW });
    const manual = createManualTimers();
    renderApp({ storage, hash: '#/appliances', timers: manual.timers });
    expect(isWarningShown()).toBe(false);

    // The browser starts refusing writes (quota exceeded).
    storage.failOn = { methods: ['setItem'] };
    await user.click(screen.getByRole('button', { name: 'Duplicate Rice cooker' }));
    manual.runAll();
    await waitFor(() => {
      expect(isWarningShown()).toBe(true);
    });

    // 20.5: in-memory data is unchanged by the failure, the stored snapshot is the last good one.
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(3);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(STORED_RAW);

    for (const [hash, heading] of PAGES) {
      await goTo(hash, heading);
      expectPersistenceWarning();
    }

    // Failed retries (timers, pagehide) neither remove nor repeat the warning.
    manual.runAll();
    dispatchPageHide();
    await settleAnnouncements();
    await goTo('#/appliances', 'Appliances');
    expectPersistenceWarning();
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(STORED_RAW);

    // 20.8: only a later successful write removes it.
    storage.failOn = null;
    await user.click(screen.getByRole('button', { name: 'Duplicate Fan' }));
    expectPersistenceWarning();
    manual.runAll();
    await waitFor(() => {
      expect(isWarningShown()).toBe(false);
    });
    expect(storedSnapshotOf(storage.peek(SNAPSHOT_STORAGE_KEY)).appliances).toHaveLength(4);
    for (const [hash, heading] of PAGES) {
      await goTo(hash, heading);
      expect(isWarningShown()).toBe(false);
    }
  });

  it('announces the warning assertively once when the startup Demo_Data write fails', async () => {
    const storage = createThrowingStorage({ methods: ['setItem'] });
    renderApp({ storage });
    expectPersistenceWarning();
    await waitFor(() => {
      expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
  });
});

describe('backup and the 21.4 message (21.4, 21.9)', () => {
  // The Demo_Data write fails after the backup succeeded, so the 21.4 message and the 20.5 warning
  // are on screen together.
  function renderUnreadableWithFailingSnapshotWrite() {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: UNREADABLE }
    );
    renderApp({ storage });
    return storage;
  }

  it('offers no control to download, restore or delete the backup on any page', async () => {
    renderUnreadableWithFailingSnapshotWrite();
    expect(screen.getByText(UNREADABLE_DATA_BACKED_UP_MESSAGE)).toBeVisible();
    expectPersistenceWarning({ hasOtherDismissible: true });
    for (const [hash, heading] of PAGES) {
      await goTo(hash, heading);
      const names = controlNames();
      expect(names.filter((name) => /backup|restore|recover/i.test(name))).toEqual([]);
      expect(names.filter((name) => /delete.*(backup|saved|stored)/i.test(name))).toEqual([]);
      // The word "backup" appears only in the 21.4 message, which is text and not a control.
      expect(screen.queryAllByRole('link', { name: /backup/i })).toEqual([]);
    }
  });

  it('shows the dismissible 21.4 message separately from the 20.5 warning, and dismissing touches no storage', async () => {
    const user = userEvent.setup();
    const storage = renderUnreadableWithFailingSnapshotWrite();
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(UNREADABLE);

    const notice = bannerContaining(UNREADABLE_DATA_BACKED_UP_MESSAGE);
    const warning = bannerContaining(PERSISTENCE_WARNING_MESSAGE);
    expect(notice).not.toBe(warning);
    expect(notice.contains(warning)).toBe(false);
    expect(warning.contains(notice)).toBe(false);
    expect(within(warning).queryByText(UNREADABLE_DATA_BACKED_UP_MESSAGE)).toBeNull();
    expect(within(notice).queryByText(PERSISTENCE_WARNING_MESSAGE)).toBeNull();
    expect(within(warning).queryByRole('button', { name: 'Dismiss notice' })).toBeNull();

    storage.clearCalls();
    await user.click(within(notice).getByRole('button', { name: 'Dismiss notice' }));

    // Scoped to the banner region: the live region keeps the announced text for a few seconds.
    expect(
      within(screen.getByRole('region', { name: 'Notifications' })).queryByText(
        UNREADABLE_DATA_BACKED_UP_MESSAGE
      )
    ).toBeNull();
    expect(isWarningShown()).toBe(true);
    expect(storage.calls).toEqual([]);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(UNREADABLE);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
  });
});

describe('storage unavailable, no controller (21.7, 20.5, 33.8)', () => {
  it('shows the warning with no dismiss control and announces it assertively exactly once (storage null)', async () => {
    renderApp({ storage: null });
    expectPersistenceWarning();
    await waitFor(() => {
      expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    // Moving between pages announces nothing more.
    await goTo('#/settings', 'Settings');
    await settleAnnouncements();
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
  });

  it('does the same when every storage call throws at startup, and attempts no write', async () => {
    const storage = createThrowingStorage();
    const manual = createManualTimers();
    renderApp({ storage, timers: manual.timers });
    expectPersistenceWarning();
    await waitFor(() => {
      expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(manual.pendingCount).toBe(0);
  });
});

describe('locked session (21.10)', () => {
  it('announces the 21.10 message once and no second announcement of the 20.5 warning', async () => {
    const user = userEvent.setup();
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: UNREADABLE }
    );
    renderApp({ storage });
    await user.click(screen.getByRole('button', { name: 'Load Demo Data' }));
    await waitFor(() => {
      expect(isWarningShown()).toBe(true);
    });

    await waitFor(() => {
      expect(announcementCount('live-assertive', LOCKED_SESSION_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', LOCKED_SESSION_MESSAGE)).toBe(1);
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(0);
  });
});
