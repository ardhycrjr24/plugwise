/**
 * Task 28.2: export and import through the real application root (`renderApp`, StrictMode).
 * Round trip, equivalence and idempotence (22, 24, 25, 37.4), confirmation, cancel and export-first
 * (24.1, 24.4, 24.5), reset (26.1, 26.2, 26.5–26.7), the 24.7 write failure, the 22.7 export-failure
 * matrix for the Settings button and the banner "Export", and the locked-session cases (21.11, D-26).
 * Rejections are in `import-rejections.test.tsx`; the service is in `tests/unit/services`.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/app';
import { prepareApp } from '@/app/boot-app';
import { PERSISTENCE_WARNING_MESSAGE } from '@/app/hooks';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import {
  LOCKED_CHANGE_NOT_SAVED_MESSAGE,
  LOCKED_RESULT_NOT_SAVED_MESSAGE,
} from '@/pages/settings-messages';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { createStartupState } from '@/services/bootstrap';
import {
  announcementCount,
  announcements,
  bannerContaining,
  createManualTimers,
  dispatchPageHide,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { fixedClock, sequentialIds } from '../support/app-harness';
import { guardConsole } from '../support/console-guard';
import {
  confirmImport,
  exportFromSettings,
  exportText,
  expectApplianceNames,
  importInput,
  jsonFile,
  renderLockedSettings,
  renderSettings,
  upload,
  yourData,
  type DownloadSpy,
} from '../support/data-management';
import { createSpyStorage, createThrowingStorage } from '../support/memory-storage';
import { renderApp, setHash } from '../support/render-app';

guardConsole();

const SECRET = 'SECRET-VALUE-28-2';
const EXPORT_FAILED = 'Export failed. Your data was not changed.';

/** Non-default settings, optional description, non-ASCII text, fractional hours, overrides. */
const RICH: PersistedData = {
  appliances: [
    {
      id: 'a-ac',
      name: 'Kipas angin ☃ & <b>x</b>',
      category: 'Cooling',
      powerWatts: 45.5,
      hoursPerDay: 7.25,
      daysPerPeriod: 28,
      quantity: 3,
      description: 'Ruang tamu, "malam"',
    },
    {
      id: 'a-pc',
      name: 'Workstation',
      category: 'Computing',
      powerWatts: 320,
      hoursPerDay: 9,
      daysPerPeriod: 20,
      quantity: 1,
    },
    {
      id: 'a-led',
      name: 'Lampu',
      category: 'Lighting',
      powerWatts: 9,
      hoursPerDay: 0.5,
      daysPerPeriod: 28,
      quantity: 12,
      description: '',
    },
  ],
  settings: {
    tariffPerKwh: 1699.5,
    currency: 'IDR',
    billingPeriodDays: 28,
    isExampleTariff: false,
  },
  scenarios: [
    {
      id: 's-night',
      name: 'Less AC',
      description: 'Shorter evenings',
      applianceOverrides: {
        'a-ac': { hoursPerDay: 3.5, quantity: 2 },
        'a-pc': { isExcluded: true },
        'a-led': { daysPerPeriod: 14 },
      },
      createdAt: '2025-02-01T10:20:30.000Z',
    },
    {
      id: 's-empty',
      name: 'No changes',
      description: '',
      applianceOverrides: {},
      createdAt: '2025-02-02T00:00:00.000Z',
    },
  ],
  isDemoData: false,
};

const OTHER: PersistedData = {
  appliances: [
    {
      id: 'o-1',
      name: 'Fridge',
      category: 'Kitchen',
      powerWatts: 150,
      hoursPerDay: 24,
      daysPerPeriod: 30,
      quantity: 1,
    },
  ],
  settings: { tariffPerKwh: 1000, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: false },
  scenarios: [],
  isDemoData: false,
};

const RICH_NAMES = ['Kipas angin ☃ & <b>x</b>', 'Workstation', 'Lampu'];
const RICH_IMPORT_MESSAGE = 'Import complete: 3 appliances and 2 scenarios imported.';

interface StoredSnapshot {
  appliances: unknown;
  settings: unknown;
  scenarios: unknown;
  isDemoData: unknown;
}

function storedData(raw: string | null): PersistedData {
  const { appliances, settings, scenarios, isDemoData } = JSON.parse(
    raw ?? 'null'
  ) as StoredSnapshot;
  return { appliances, settings, scenarios, isDemoData } as PersistedData;
}

/** Renders `data` from storage, exports it from Settings and unmounts. */
async function exportOf(data: PersistedData): Promise<string> {
  const user = userEvent.setup();
  const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(data) });
  const { download, unmount } = renderSettings({ storage });
  const text = await exportFromSettings(user, download);
  unmount();
  return text;
}

describe('round trip, equivalence and idempotence (22, 25, 37.4)', () => {
  it('imports the exported file of a rich data set into a fresh app and gets equal data', async () => {
    const user = userEvent.setup();
    const exported = await exportOf(RICH);
    expect(exported).toBe(exportText(RICH));
    const parsed = JSON.parse(exported) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      version: '1.0',
      appliances: RICH.appliances,
      settings: RICH.settings,
      scenarios: RICH.scenarios,
      isDemoData: false,
    });

    const manual = createManualTimers();
    const storage = createSpyStorage();
    const { download } = renderSettings({ storage, timers: manual.timers });
    await upload(user, jsonFile(exported));
    await confirmImport(user);
    expect(yourData().getByText(RICH_IMPORT_MESSAGE)).toBeVisible();

    // In-memory state: the export of the imported state is byte-identical, order and ids kept.
    expect(await exportFromSettings(user, download)).toBe(exported);
    // Stored state: the normal persistence path writes exactly the imported data.
    manual.runAll();
    expect(storedData(storage.peek(SNAPSHOT_STORAGE_KEY))).toEqual(RICH);
    await expectApplianceNames(RICH_NAMES);
    // Imported text is shown as literal characters (23.11).
    expect(document.querySelector('main b')).toBeNull();
  });

  it('replaces different data in an app that already holds other records', async () => {
    const user = userEvent.setup();
    const exported = exportText(RICH);
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(OTHER) });
    const { download } = renderSettings({ storage });
    expect(await exportFromSettings(user, download)).toBe(exportText(OTHER));
    await upload(user, jsonFile(exported));
    await confirmImport(user);
    expect(await exportFromSettings(user, download)).toBe(exported);
    await expectApplianceNames(RICH_NAMES);
    expect(screen.queryByText('Fridge')).toBeNull();
  });

  it('round-trips Demo_Data: isDemoData and the example tariff survive', async () => {
    const user = userEvent.setup();
    const demoExport = await exportOf(DEMO_DATA);
    expect(JSON.parse(demoExport)).toMatchObject({ isDemoData: true });

    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(RICH) });
    const manual = createManualTimers();
    const { download } = renderSettings({ storage, timers: manual.timers });
    await upload(user, jsonFile(demoExport));
    await confirmImport(user);
    expect(await exportFromSettings(user, download)).toBe(demoExport);
    expect(screen.getByText('Example tariff')).toBeVisible();
    manual.runAll();
    expect(storedData(storage.peek(SNAPSHOT_STORAGE_KEY))).toEqual(DEMO_DATA);
  });

  it('is idempotent: importing the same file twice, and export → import → export, change nothing', async () => {
    const user = userEvent.setup();
    const exported = exportText(RICH);
    const manual = createManualTimers();
    const storage = createSpyStorage();
    const { download } = renderSettings({ storage, timers: manual.timers });

    const file = jsonFile(exported);
    await upload(user, file);
    await confirmImport(user);
    const first = await exportFromSettings(user, download);
    manual.runAll();
    const storedAfterFirst = storage.peek(SNAPSHOT_STORAGE_KEY);

    // The same file again (the input was reset after the first import).
    expect(importInput().value).toBe('');
    await upload(user, file);
    await confirmImport(user);
    const second = await exportFromSettings(user, download);
    manual.runAll();

    // Export → import → export of the app's own output.
    await upload(user, jsonFile(second));
    await confirmImport(user);
    const third = await exportFromSettings(user, download);
    manual.runAll();

    expect([first, second, third]).toEqual([exported, exported, exported]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(storedAfterFirst);
    expect(storedData(storedAfterFirst)).toEqual(RICH);
  });
});

describe('import confirmation (24.1, 24.4, 24.5)', () => {
  it('Cancel and "Export current data first" leave data unchanged; export-first downloads the old data', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(RICH) });
    const manual = createManualTimers();
    const { download } = renderSettings({ storage, timers: manual.timers });
    storage.clearCalls();
    await upload(user, jsonFile(exportText(OTHER)));
    const dialog = await screen.findByRole('dialog', { name: 'Replace all data?' });
    expect(dialog).toHaveTextContent('1 appliance and 0 scenarios');

    await user.click(within(dialog).getByRole('button', { name: 'Export current data first' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(exportText(RICH));
    expect(screen.getByRole('dialog')).toBe(dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(importInput().value).toBe('');
    expect(manual.pendingCount).toBe(0);
    expect(storage.calls).toEqual([]);
    expect(await exportFromSettings(user, download)).toBe(exportText(RICH));
    await expectApplianceNames(RICH_NAMES);
  });
});

describe('reset to Demo_Data (26.1, 26.2, 26.5–26.7)', () => {
  it('exports first, confirms, announces through the polite live region and persists Demo_Data', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(RICH) });
    const manual = createManualTimers();
    const { download } = renderSettings({ storage, timers: manual.timers });
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Export current data first' }));
    expect(download.mock.calls[0]?.[1]).toBe(exportText(RICH));
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));
    expect(yourData().getByText('Demo data loaded.')).toBeVisible();
    await settleAnnouncements();
    expect(announcementCount('live-polite', 'Demo data loaded.')).toBe(1);
    expect(announcements('live-assertive')).toEqual([]);
    expect(await exportFromSettings(user, download)).toBe(exportText(DEMO_DATA));
    manual.runAll();
    expect(storedData(storage.peek(SNAPSHOT_STORAGE_KEY))).toEqual(DEMO_DATA);
  });

  it('Cancel changes nothing', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(RICH) });
    const { download } = renderSettings({ storage });
    storage.clearCalls();
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' })
    );
    expect(storage.calls).toEqual([]);
    expect(await exportFromSettings(user, download)).toBe(exportText(RICH));
  });
});

describe('write failure after a confirmed replacement (24.7, 20.5, 20.8)', () => {
  function failingSetup() {
    const storage = createThrowingStorage(null, { [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(OTHER) });
    const manual = createManualTimers();
    const view = renderSettings({ storage, timers: manual.timers });
    return { ...view, storage, manual };
  }

  const isWarningShown = (): boolean =>
    within(screen.getByRole('region', { name: 'Notifications' })).queryByText(
      PERSISTENCE_WARNING_MESSAGE
    ) !== null;

  it('keeps the imported data in memory, shows the warning with the success message, and a later write clears it', async () => {
    const user = userEvent.setup();
    const { storage, manual, download } = failingSetup();
    expect(isWarningShown()).toBe(false);
    const storedBefore = storage.peek(SNAPSHOT_STORAGE_KEY);

    storage.failOn = { methods: ['setItem'] };
    await upload(user, jsonFile(exportText(RICH)));
    await confirmImport(user);
    manual.runAll();
    await waitFor(() => {
      expect(isWarningShown()).toBe(true);
    });

    // 24.7: the success message stays, and nothing in the page claims the data was saved.
    expect(yourData().getByText(RICH_IMPORT_MESSAGE)).toBeVisible();
    expect(yourData().queryByText(/saved|stored|persisted/i)).toBeNull();
    expect(screen.queryByText(LOCKED_CHANGE_NOT_SAVED_MESSAGE)).toBeNull();
    // The in-memory data is the imported data; the stored snapshot is still the old one.
    expect(await exportFromSettings(user, download)).toBe(exportText(RICH));
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(storedBefore);
    expect(storage.callsOf('setItem').every((call) => call.threw)).toBe(true);

    // The warning is persistent and announced assertively once; the success is announced politely.
    manual.runAll();
    dispatchPageHide();
    await settleAnnouncements();
    expect(isWarningShown()).toBe(true);
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
    expect(announcements('live-polite')).toContain(RICH_IMPORT_MESSAGE);

    // 20.8: the next successful write removes it and stores the in-memory data.
    storage.failOn = null;
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset to demo data' })
    );
    manual.runAll();
    await waitFor(() => {
      expect(isWarningShown()).toBe(false);
    });
    expect(storedData(storage.peek(SNAPSHOT_STORAGE_KEY))).toEqual(DEMO_DATA);
  });

  it('does the same for a confirmed reset', async () => {
    const user = userEvent.setup();
    const { storage, manual, download } = failingSetup();
    storage.failOn = { methods: ['setItem'] };
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset to demo data' })
    );
    manual.runAll();
    await waitFor(() => {
      expect(isWarningShown()).toBe(true);
    });
    expect(yourData().getByText('Demo data loaded.')).toBeVisible();
    expect(await exportFromSettings(user, download)).toBe(exportText(DEMO_DATA));
    expect(storedData(storage.peek(SNAPSHOT_STORAGE_KEY))).toEqual(OTHER);
  });
});

describe('export failure (22.7)', () => {
  function throwing(download: DownloadSpy): void {
    download.mockImplementation(() => {
      throw new Error(SECRET);
    });
  }

  it('Settings: shows the message, announces it assertively once, changes nothing, then a retry succeeds', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(RICH) });
    const manual = createManualTimers();
    const { download } = renderSettings({ storage, timers: manual.timers });
    throwing(download);
    storage.clearCalls();
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(yourData().getByText(EXPORT_FAILED)).toBeVisible();
    await settleAnnouncements();
    expect(announcementCount('live-assertive', EXPORT_FAILED)).toBe(1);
    expect(announcements('live-polite')).toEqual([]);
    expect(document.body.textContent).not.toContain(SECRET);
    expect(storage.calls).toEqual([]);
    expect(manual.pendingCount).toBe(0);
    await expectApplianceNames(RICH_NAMES);

    download.mockImplementation(() => undefined);
    await goTo('#/settings', 'Settings');
    expect(await exportFromSettings(user, download)).toBe(exportText(RICH));
  });

  it('banner: a failing download shows the error banner above the page, once, with the 20.5 warning kept', async () => {
    const user = userEvent.setup();
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const manual = createManualTimers();
    const download: DownloadSpy = vi.fn<(fileName: string, text: string) => void>(() => {
      throw new Error(SECRET);
    });
    renderApp({ storage, download, timers: manual.timers, hash: '#/dashboard' });
    const warning = bannerContaining(PERSISTENCE_WARNING_MESSAGE);
    storage.clearCalls();
    await user.click(within(warning).getByRole('button', { name: 'Export' }));

    const main = within(screen.getByRole('main'));
    expect(main.getByText(EXPORT_FAILED)).toBeVisible();
    expect(main.getAllByText(EXPORT_FAILED)).toHaveLength(1);
    await settleAnnouncements();
    expect(announcementCount('live-assertive', EXPORT_FAILED)).toBe(1);
    expect(document.body.textContent).not.toContain(SECRET);
    // The 20.5 warning stays, unchanged, and nothing was written or scheduled by the export.
    expect(bannerContaining(PERSISTENCE_WARNING_MESSAGE)).toBe(warning);
    expect(within(warning).getByRole('button', { name: 'Export' })).toBeVisible();
    expect(storage.calls).toEqual([]);
    expect(manual.pendingCount).toBe(0);
    expect(window.location.hash).toBe('#/dashboard');

    // A second failure announces again but keeps a single banner.
    await user.click(within(warning).getByRole('button', { name: 'Export' }));
    expect(main.getAllByText(EXPORT_FAILED)).toHaveLength(1);

    // A success removes the error banner.
    download.mockImplementation(() => undefined);
    download.mockClear();
    await user.click(within(warning).getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(exportText(DEMO_DATA));
    expect(main.queryByText(EXPORT_FAILED)).toBeNull();
    expect(bannerContaining(PERSISTENCE_WARNING_MESSAGE)).toBe(warning);
  });

  it('locked session: both exports fail without changing data or touching storage', async () => {
    const user = userEvent.setup();
    const { download, storage } = await renderLockedSettings(user);
    throwing(download);
    const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
    await user.click(notifications.getByRole('button', { name: 'Export' }));
    expect(within(screen.getByRole('main')).getAllByText(EXPORT_FAILED)).toHaveLength(1);
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(yourData().getAllByText(EXPORT_FAILED).length).toBeGreaterThan(0);
    await settleAnnouncements();
    expect(announcementCount('live-assertive', EXPORT_FAILED)).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toContain(SECRET);
    expect(storage.calls).toEqual([]);
    expect(notifications.getAllByRole('button', { name: 'Export' })).toHaveLength(1);

    download.mockImplementation(() => undefined);
    expect(await exportFromSettings(user, download)).toBe(exportText(DEMO_DATA));
  });

  describe('in-memory data that fails the data check (D-26)', () => {
    const INVALID: PersistedData = {
      ...DEMO_DATA,
      appliances: [{ ...DEMO_DATA.appliances[0]!, powerWatts: -1 }],
    };

    /** The real `App` with a boot state the data check rejects (boot itself never produces one). */
    function renderInvalid(download: DownloadSpy) {
      vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      setHash('#/settings');
      const prepared = prepareApp({
        storage: null,
        clock: fixedClock,
        newId: sequentialIds(),
        location: window.location,
        history: window.history,
      });
      if (prepared.boot.kind !== 'ready') throw new Error('Expected a ready boot');
      const boot = { ...prepared.boot, state: createStartupState(INVALID) };
      return render(<App boot={boot} deps={{ ...prepared.deps, download }} />, {
        reactStrictMode: true,
      });
    }

    it('disables the Settings button with an explanation, offers no banner export, and never downloads', async () => {
      const user = userEvent.setup();
      const download: DownloadSpy = vi.fn<(fileName: string, text: string) => void>();
      renderInvalid(download);
      const button = yourData().getByRole('button', { name: 'Export' });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(/did not pass the data check/);
      await user.click(button);
      const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
      expect(notifications.queryByRole('button', { name: 'Export' })).toBeNull();
      expect(download).not.toHaveBeenCalled();
      expect(screen.queryByText(EXPORT_FAILED)).toBeNull();
      await settleAnnouncements();
      expect(announcements('live-assertive')).not.toContain(EXPORT_FAILED);
    });

    it('still lets the user import and then export valid data', async () => {
      const user = userEvent.setup();
      const download: DownloadSpy = vi.fn<(fileName: string, text: string) => void>();
      renderInvalid(download);
      await upload(user, jsonFile(exportText(OTHER)));
      const dialog = await screen.findByRole('dialog', { name: 'Replace all data?' });
      expect(
        within(dialog).getByRole('button', { name: 'Export current data first' })
      ).toBeDisabled();
      await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }));
      expect(yourData().getByRole('button', { name: 'Export' })).toBeEnabled();
      expect(await exportFromSettings(user, download)).toBe(exportText(OTHER));
    });
  });
});

describe('locked session (21.11, 24.1, 26.1, D-26)', () => {
  it('Export stays enabled, and after import and reset the messages and dialogs carry the extra text with no storage call', async () => {
    const user = userEvent.setup();
    const { download, storage } = await renderLockedSettings(user);
    expect(yourData().getByRole('button', { name: 'Export' })).toBeEnabled();

    await upload(user, jsonFile(exportText(RICH)));
    const importDialog = await screen.findByRole('dialog', { name: 'Replace all data?' });
    expect(importDialog).toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(importDialog).getByRole('button', { name: 'Replace my data' }));
    const importMessage = `${RICH_IMPORT_MESSAGE} ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}`;
    expect(yourData().getByText(importMessage)).toBeVisible();
    expect(await exportFromSettings(user, download)).toBe(exportText(RICH));

    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    const resetDialog = await screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
    expect(resetDialog).toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(resetDialog).getByRole('button', { name: 'Reset to demo data' }));
    expect(
      yourData().getByText(`Demo data loaded. ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}`)
    ).toBeVisible();
    expect(await exportFromSettings(user, download)).toBe(exportText(DEMO_DATA));

    dispatchPageHide();
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.calls).toEqual([]);
  });

  it('in a normal session neither the dialogs nor the messages carry the extra text', async () => {
    const user = userEvent.setup();
    renderSettings();
    await upload(user, jsonFile(exportText(RICH)));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).not.toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }));
    expect(yourData().getByText(RICH_IMPORT_MESSAGE)).toBeVisible();
    expect(document.body.textContent).not.toContain(LOCKED_CHANGE_NOT_SAVED_MESSAGE);
  });
});
