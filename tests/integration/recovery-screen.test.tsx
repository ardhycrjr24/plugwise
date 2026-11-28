/**
 * Task 22.6: the Recovery_Screen and the locked session through the real application root
 * (`renderApp` runs the same `prepareApp` and `App` as `main.tsx`, in StrictMode): bootstrap →
 * `RecoveryScreen` → `startLockedSession()`. Requirements 21.4, 21.6, 21.10, 21.11, 24.1, 26.1,
 * 33.8, 33.10, 37.13(a)(b)(c)(d), 40.11; D-22, D-26.
 *
 * Every test installs a spy on `window.addEventListener` before rendering and a spy on
 * `createPersistenceController` (the single controller construction point), and uses a spy storage.
 * No fake or inert controller is used.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  UNREADABLE_DATA_BACKED_UP_MESSAGE,
} from '@/app/hooks';
import {
  LOAD_DEMO_DATA_LABEL,
  RECOVERY_SCREEN_DEMO_NOTICE,
  RECOVERY_SCREEN_EXPLANATION,
  RECOVERY_SCREEN_HEADING,
  RECOVERY_SCREEN_TITLE,
} from '@/components/layout/recovery-screen';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildExportFile, serializeExportFile } from '@/domain/serialization/export-file';
import {
  LOCKED_CHANGE_NOT_SAVED_MESSAGE,
  LOCKED_RESULT_NOT_SAVED_MESSAGE,
  RESET_SUCCESS_MESSAGE,
  importSuccessMessage,
  withLockedNotice,
} from '@/pages/settings-messages';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import * as persistenceController from '@/services/persistence-controller';
import { UPDATED_IN_ANOTHER_TAB_MESSAGE } from '@/services/persistence-controller';
import {
  announcementCount,
  announcements,
  bannerContaining,
  createManualTimers,
  dispatchLifecycleEvents,
  dispatchStorageEvent,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { FIXED_NOW } from '../support/app-harness';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage, createThrowingStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

const UNREADABLE = '{not json';
const WATCHED_EVENTS = ['storage', 'pagehide', 'visibilitychange', 'pageshow'] as const;
const EXPLANATION = `${RECOVERY_SCREEN_EXPLANATION} ${RECOVERY_SCREEN_DEMO_NOTICE}`;
const REPLACE_BUTTON = "Replace saved data with this tab's version";

const IMPORTED: PersistedData = {
  appliances: [
    {
      id: 'imp-1',
      name: 'Fridge',
      category: 'Kitchen',
      powerWatts: 150,
      hoursPerDay: 24,
      daysPerPeriod: 30,
      quantity: 1,
    },
    {
      id: 'imp-2',
      name: 'Fan',
      category: 'Cooling',
      powerWatts: 40,
      hoursPerDay: 6,
      daysPerPeriod: 30,
      quantity: 2,
    },
  ],
  settings: { tariffPerKwh: 1000, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: [
    {
      id: 'sc-1',
      name: 'Less fan',
      description: '',
      applianceOverrides: { 'imp-2': { hoursPerDay: 3 } },
      createdAt: '2025-02-01T00:00:00.000Z',
    },
  ],
  isDemoData: false,
};
const IMPORT_FILE_TEXT = serializeExportFile(buildExportFile(IMPORTED, FIXED_NOW));
const IMPORT_SUCCESS = importSuccessMessage(2, 1);

/** Storage whose snapshot is unreadable and whose backup write always throws (21.6). */
function unreadableWithFailingBackup() {
  return createThrowingStorage(
    { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
    { [SNAPSHOT_STORAGE_KEY]: UNREADABLE }
  );
}

/**
 * Spies installed before anything renders: window listener registrations and the single
 * controller construction point.
 */
function installSpies() {
  const addWindowListener = vi.spyOn(window, 'addEventListener');
  const addDocumentListener = vi.spyOn(document, 'addEventListener');
  const construct = vi.spyOn(persistenceController, 'createPersistenceController');
  const watched = (): string[] =>
    [...addWindowListener.mock.calls, ...addDocumentListener.mock.calls]
      .map(([type]) => type)
      .filter((type) => (WATCHED_EVENTS as readonly string[]).includes(type));
  return { construct, watched };
}

function renderRecovery(hash = '#/settings') {
  const spies = installSpies();
  const storage = unreadableWithFailingBackup();
  const manual = createManualTimers();
  const download = vi.fn<(fileName: string, text: string) => void>();
  const view = renderApp({ storage, hash, timers: manual.timers, download });
  return { ...spies, ...view, storage, manual, download };
}

const yourData = () => within(screen.getByRole('region', { name: 'Your data' }));
const notifications = () => within(screen.getByRole('region', { name: 'Notifications' }));

function successfulWrites(storage: ReturnType<typeof createThrowingStorage>) {
  return storage.callsOf('setItem').filter((call) => !call.threw);
}

/** Clicks "Load Demo Data" and waits for the app shell of the locked session. */
async function enterLockedSession(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: LOAD_DEMO_DATA_LABEL }));
  await waitFor(() => {
    expect(screen.queryByRole('heading', { level: 1, name: RECOVERY_SCREEN_HEADING })).toBeNull();
  });
}

function importFile(): File {
  return new File([IMPORT_FILE_TEXT], 'plugwise.json', { type: 'application/json' });
}

describe('(a) Recovery_Screen: unreadable value, backup cannot be written (37.13(a))', () => {
  it('shows only the Recovery_Screen, writes nothing and announces the explanation once', async () => {
    const { storage, construct, watched } = renderRecovery('#/settings');

    // Structure: own main, one h1, title, no navigation, no dialog.
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe('Saved data could not be read');
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(document.title).toBe(RECOVERY_SCREEN_TITLE);
    expect(document.title).toBe('Saved data could not be read — PlugWise');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();

    // The only interactive control is "Load Demo Data"; nothing mentions export or replace.
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName('Load Demo Data');
    const main = screen.getByRole('main');
    expect(
      main.querySelectorAll('a, button, input, select, textarea, [tabindex="0"]')
    ).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
    expect(screen.queryByText(/export/i)).toBeNull();
    for (const element of document.body.querySelectorAll('*')) {
      const label = [
        element.textContent,
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
      ].join(' ');
      expect(label.toLowerCase()).not.toContain('export');
    }
    expect(screen.queryByText(REPLACE_BUTTON)).toBeNull();
    expect(screen.queryByRole('button', { name: /replace/i })).toBeNull();

    // Demo_Data is not rendered, and the URL hash is untouched.
    expect(screen.queryByText('AC')).toBeNull();
    expect(screen.queryByText('Laptop')).toBeNull();
    expect(screen.queryByText('138,60 kWh')).toBeNull();
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).toBeNull();
    expect(window.location.hash).toBe('#/settings');

    // Announced once through the assertive region, under StrictMode.
    await waitFor(() => {
      expect(announcementCount('live-assertive', EXPLANATION)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', EXPLANATION)).toBe(1);
    expect(announcements('live-polite')).toEqual([]);

    // Nothing succeeded on either key: one failed backup attempt, no removal, raw unchanged.
    const sets = storage.callsOf('setItem');
    expect(sets.length).toBeLessThanOrEqual(1);
    for (const call of sets) {
      expect(call.key).toBe(SNAPSHOT_BACKUP_STORAGE_KEY);
      expect(call.threw).toBe(true);
    }
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(construct).not.toHaveBeenCalled();
    expect(watched()).toEqual([]);
  });
});

describe('(b) "Load Demo Data": the locked session (37.13(b), 21.10, 21.11, 40.11)', () => {
  it('starts the shell with Demo_Data, the 20.5 warning and the 21.10 message, and Export works', async () => {
    const user = userEvent.setup();
    const { storage, construct, watched, manual, download } = renderRecovery('#/dashboard');
    await waitFor(() => {
      expect(announcementCount('live-assertive', EXPLANATION)).toBe(1);
    });
    const callsAtRecovery = storage.calls.length;
    const registrationsBefore = watched();
    expect(registrationsBefore).toEqual([]);

    await enterLockedSession(user);
    // No Confirmation_Dialog was needed.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    expect(screen.getAllByText('138,60 kWh').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rp207.900').length).toBeGreaterThan(0);
    await goTo('#/appliances', 'Appliances');
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(3);

    // The persistent 20.5 warning (no dismiss control) and the exact 21.10 message.
    const warning = bannerContaining(PERSISTENCE_WARNING_MESSAGE);
    expect(within(warning).queryByRole('button', { name: /dismiss/i })).toBeNull();
    expect(within(warning).getByRole('button', { name: 'Export' })).toBeEnabled();
    expect(
      notifications().getByText(
        'Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data.'
      )
    ).toBeVisible();
    expect(LOCKED_SESSION_MESSAGE).toBe(
      'Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data.'
    );
    await waitFor(() => {
      expect(announcementCount('live-assertive', LOCKED_SESSION_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', LOCKED_SESSION_MESSAGE)).toBe(1);

    // Export is available in the warning and in Settings → Your data (21.11(i)).
    await goTo('#/settings', 'Settings');
    expect(yourData().getByRole('button', { name: 'Export' })).toBeEnabled();
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    await user.click(notifications().getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(2);
    for (const call of download.mock.calls) {
      expect(call[1]).toBe(serializeExportFile(buildExportFile(DEMO_DATA, FIXED_NOW)));
    }

    // No persistence listener, no controller, no timer, at the application boundary.
    expect(watched()).toEqual(registrationsBefore);
    expect(construct).toHaveBeenCalledTimes(0);
    expect(manual.pendingCount).toBe(0);
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.calls.slice(callsAtRecovery)).toEqual([]);
  });

  it('moves focus to the Dashboard h1 after "Load Demo Data" and writes nothing (A-3, 2.4.3)', async () => {
    const user = userEvent.setup();
    const { storage } = renderRecovery('#/dashboard');
    const callsAtRecovery = storage.calls.length;
    await enterLockedSession(user);
    const heading = screen.getByRole('heading', { level: 1, name: 'Dashboard' });
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(window.location.hash).toBe('#/dashboard');
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.calls.slice(callsAtRecovery)).toEqual([]);
  });

  it.each(['', '#', '#/'])(
    'replaces the empty hash %j with #/dashboard after "Load Demo Data" and focuses the h1 (27.8, 21.6)',
    async (emptyHash) => {
      const user = userEvent.setup();
      const { storage } = renderRecovery(emptyHash);
      // The Recovery_Screen leaves the hash alone while shown (21.6).
      expect(
        screen.getByRole('heading', { level: 1, name: RECOVERY_SCREEN_HEADING })
      ).toBeVisible();
      const shownHash = window.location.hash;
      expect(['', '#', '#/']).toContain(shownHash);
      const callsAtRecovery = storage.calls.length;
      const historyLength = window.history.length;
      await enterLockedSession(user);
      const heading = await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
      expect(window.location.hash).toBe('#/dashboard');
      expect(window.history.length).toBe(historyLength);
      await waitFor(() => {
        expect(document.activeElement).toBe(heading);
      });
      expect(storage.calls.slice(callsAtRecovery)).toEqual([]);
      expect(successfulWrites(storage)).toEqual([]);
    }
  );
  it('does not move focus to the h1 on a normal start (the move is recovery-only)', async () => {
    renderApp({ storage: createSpyStorage(), hash: '#/dashboard' });
    const heading = await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(heading).toBeVisible();
    expect(document.activeElement).toBe(document.body);
  });

  it('writes and reads nothing after a local edit, timers and every lifecycle event', async () => {
    const user = userEvent.setup();
    const { storage, construct, watched, manual } = renderRecovery('#/appliances');
    await enterLockedSession(user);
    await goTo('#/appliances', 'Appliances');
    const callsAfterStartup = storage.calls.length;
    const setCallsAfterStartup = storage.callsOf('setItem').length;

    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(4);
    manual.runAll();
    await settleAnnouncements();
    dispatchLifecycleEvents();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
    });
    await settleAnnouncements();

    expect(manual.pendingCount).toBe(0);
    expect(storage.calls.length).toBe(callsAfterStartup);
    expect(storage.callsOf('setItem')).toHaveLength(setCallsAfterStartup);
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(construct).not.toHaveBeenCalled();
    expect(watched()).toEqual([]);
    // The session stays locked.
    expect(notifications().getByText(LOCKED_SESSION_MESSAGE)).toBeVisible();
    expect(bannerContaining(PERSISTENCE_WARNING_MESSAGE)).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Data changed in another tab' })).toBeNull();
  });

  it('import: the dialog says the result is not saved, the message carries the 21.11(ii) text, nothing is written', async () => {
    const user = userEvent.setup();
    const { storage, download, watched } = renderRecovery('#/settings');
    await enterLockedSession(user);
    await goTo('#/settings', 'Settings');
    const callsAtStart = storage.calls.length;

    await user.upload(screen.getByLabelText<HTMLInputElement>('Import data'), importFile());
    const dialog = await screen.findByRole('dialog', { name: 'Replace all data?' });
    expect(dialog).toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }));

    const message = `${IMPORT_SUCCESS} ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}`;
    expect(message).toBe(withLockedNotice(IMPORT_SUCCESS, true));
    expect(
      message.endsWith(
        'This change is not saved and will be lost when the session ends unless you export your data.'
      )
    ).toBe(true);
    expect(yourData().getByText(message)).toBeVisible();
    await settleAnnouncements();
    expect(announcementCount('live-polite', message)).toBe(1);

    // Exports remain available and export the imported data.
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(IMPORT_FILE_TEXT);
    expect(notifications().getByRole('button', { name: 'Export' })).toBeEnabled();

    expect(storage.calls.slice(callsAtStart)).toEqual([]);
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(watched()).toEqual([]);
    expect(notifications().getByText(LOCKED_SESSION_MESSAGE)).toBeVisible();
  });

  it('reset: the dialog says the result is not saved, the message carries the 21.11(ii) text, nothing is written', async () => {
    const user = userEvent.setup();
    const { storage, download, watched } = renderRecovery('#/settings');
    await enterLockedSession(user);
    await goTo('#/settings', 'Settings');
    const callsAtStart = storage.calls.length;

    await user.upload(screen.getByLabelText<HTMLInputElement>('Import data'), importFile());
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' })
    );
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
    expect(dialog).toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));

    const message = `${RESET_SUCCESS_MESSAGE} ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}`;
    expect(message).toBe(withLockedNotice(RESET_SUCCESS_MESSAGE, true));
    expect(yourData().getByText(message)).toBeVisible();
    await settleAnnouncements();
    expect(announcementCount('live-polite', message)).toBe(1);

    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(
      serializeExportFile(buildExportFile(DEMO_DATA, FIXED_NOW))
    );

    expect(storage.calls.slice(callsAtStart)).toEqual([]);
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(watched()).toEqual([]);
    expect(notifications().getByText(LOCKED_SESSION_MESSAGE)).toBeVisible();
  });
});

describe('(c) unreadable value with a succeeding backup (37.13(c), 21.4)', () => {
  it('starts on Demo_Data with the 21.4 message, backs up before the snapshot and persists later edits', async () => {
    const user = userEvent.setup();
    const { construct, watched } = installSpies();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: UNREADABLE });
    const manual = createManualTimers();
    renderApp({ storage, hash: '#/dashboard', timers: manual.timers });

    // No Recovery_Screen: the app shell with Demo_Data.
    expect(screen.queryByRole('heading', { level: 1, name: RECOVERY_SCREEN_HEADING })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    expect(screen.getAllByText('138,60 kWh').length).toBeGreaterThan(0);
    expect(document.title).not.toBe(RECOVERY_SCREEN_TITLE);

    // 21.4: shown, announced assertively once; no 20.5 warning, no locked message.
    expect(notifications().getByText(UNREADABLE_DATA_BACKED_UP_MESSAGE)).toBeVisible();
    await waitFor(() => {
      expect(announcementCount('live-assertive', UNREADABLE_DATA_BACKED_UP_MESSAGE)).toBe(1);
    });
    await settleAnnouncements();
    expect(announcementCount('live-assertive', UNREADABLE_DATA_BACKED_UP_MESSAGE)).toBe(1);
    expect(notifications().queryByText(PERSISTENCE_WARNING_MESSAGE)).toBeNull();
    expect(notifications().queryByText(LOCKED_SESSION_MESSAGE)).toBeNull();

    // The backup holds the raw value, written before the Demo_Data snapshot.
    const sets = storage.callsOf('setItem');
    expect(sets.map((call) => call.key)).toEqual([
      SNAPSHOT_BACKUP_STORAGE_KEY,
      SNAPSHOT_STORAGE_KEY,
    ]);
    expect(sets[0]?.value).toBe(UNREADABLE);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(UNREADABLE);
    const snapshot = JSON.parse(storage.peek(SNAPSHOT_STORAGE_KEY) ?? 'null') as PersistedData;
    expect(snapshot.isDemoData).toBe(true);
    expect(snapshot.appliances.map(({ name }) => name)).toEqual(['AC', 'Laptop', 'LED lamp']);

    // A normal session: one controller, listeners registered, later edits are persisted.
    expect(construct).toHaveBeenCalledTimes(1);
    expect(watched()).toEqual(expect.arrayContaining([...WATCHED_EVENTS]));
    await goTo('#/appliances', 'Appliances');
    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    expect(manual.pendingCount).toBeGreaterThan(0);
    manual.runAll();
    const stored = JSON.parse(storage.peek(SNAPSHOT_STORAGE_KEY) ?? 'null') as PersistedData;
    expect(stored.appliances).toHaveLength(4);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(UNREADABLE);
  });
});

describe('(d) storage events during a Session_Lock (37.13(d), 40.11)', () => {
  it('produce no banner, notice, announcement, write or UI change', async () => {
    const user = userEvent.setup();
    const { storage, construct, watched } = renderRecovery('#/appliances');
    await enterLockedSession(user);
    await goTo('#/appliances', 'Appliances');
    await settleAnnouncements();

    const callsBefore = storage.calls.length;
    const mainBefore = screen.getByRole('main').innerHTML;
    const bannersBefore = screen.getByRole('region', { name: 'Notifications' }).innerHTML;
    const assertiveBefore = announcements('live-assertive');
    const politeBefore = announcements('live-polite');

    const validRaw = rawSnapshotOf(IMPORTED);
    const changes: readonly (string | null)[] = [validRaw, '{also not json', null];
    for (const raw of changes) {
      if (raw === null) storage.inner.removeItem(SNAPSHOT_STORAGE_KEY);
      else storage.inner.setItem(SNAPSHOT_STORAGE_KEY, raw);
      dispatchStorageEvent(storage);
      await settleAnnouncements();

      expect(screen.queryByRole('region', { name: 'Data changed in another tab' })).toBeNull();
      expect(screen.queryByText(REPLACE_BUTTON)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Load latest data' })).toBeNull();
      expect(screen.queryByText(UPDATED_IN_ANOTHER_TAB_MESSAGE)).toBeNull();
      expect(announcements('live-assertive')).toEqual(assertiveBefore);
      expect(announcements('live-polite')).toEqual(politeBefore);
      expect(storage.calls.length).toBe(callsBefore);
      expect(screen.getByRole('main').innerHTML).toBe(mainBefore);
      expect(screen.getByRole('region', { name: 'Notifications' }).innerHTML).toBe(bannersBefore);
    }

    expect(screen.getAllByRole('button', { name: /^Duplicate / })).toHaveLength(3);
    expect(notifications().getByText(LOCKED_SESSION_MESSAGE)).toBeVisible();
    expect(successfulWrites(storage)).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(construct).not.toHaveBeenCalled();
    expect(watched()).toEqual([]);
  });
});
