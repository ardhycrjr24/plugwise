/**
 * Task 28.1: Settings → Your data, through the real application root (`renderApp`): export download,
 * import pipeline with confirmation, reset to Demo_Data, the locked-session variants (21.11, D-26)
 * and the banners' "Export" action. The full export/import matrix is Task 28.2 and the
 * Recovery_Screen application test is Task 22.6; this file is the page-level proof for 28.1.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ExportEnvironmentContext } from '@/app/contexts/export-environment';
import { useUnsavedChanges, type UnsavedChangesReader } from '@/app/unsaved-changes';
import type { PersistedData } from '@/domain/models/data-set';
import { MAX_IMPORT_FILE_BYTES } from '@/domain/models/limits';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildExportFile, serializeExportFile } from '@/domain/serialization/export-file';
import { SettingsPage } from '@/pages/settings-page';
import {
  LOCKED_CHANGE_NOT_SAVED_MESSAGE,
  LOCKED_RESULT_NOT_SAVED_MESSAGE,
} from '@/pages/settings-messages';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { downloadTextFile } from '@/services/export-download';
import {
  announcements,
  createManualTimers,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { FIXED_NOW, fixedClock } from '../support/app-harness';
import { guardConsole } from '../support/console-guard';
import {
  createSpyStorage,
  createThrowingStorage,
  type SpyStorage,
} from '../support/memory-storage';
import { renderApp, type RenderAppOptions } from '../support/render-app';
import { renderWithProviders } from '../support/render-with-providers';

guardConsole();

const SECRET = 'SECRET-VALUE-28-1';
const EXPORT_FAILED = 'Export failed. Your data was not changed.';
const NOT_JSON_SUMMARY = 'The file is not valid JSON.';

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
const IMPORT_SUCCESS = 'Import complete: 2 appliances and 1 scenario imported.';

function exportText(data: PersistedData): string {
  return serializeExportFile(buildExportFile(data, FIXED_NOW));
}

function localFileName(): string {
  const now = fixedClock();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `plugwise-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

function jsonFile(content: unknown, name = 'plugwise.json'): File {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return new File([text], name, { type: 'application/json' });
}

function validDocument(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { version: '1.0', ...(JSON.parse(exportText(IMPORTED)) as object), ...overrides };
}

const yourData = () => within(screen.getByRole('region', { name: 'Your data' }));
const importInput = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>('Import data');

type User = ReturnType<typeof userEvent.setup>;

type SettingsRenderOptions = Omit<RenderAppOptions, 'storage' | 'download'> & {
  readonly storage?: SpyStorage;
};

function renderSettings(options: SettingsRenderOptions = {}) {
  const download = vi.fn<(fileName: string, text: string) => void>();
  const storage = options.storage ?? createSpyStorage();
  const view = renderApp({ hash: '#/settings', ...options, download, storage });
  return { ...view, download, storage };
}

/** Storage that cannot be obtained (21.7): the 20.5 warning and its export button are shown. */
function renderWithoutStorage(hash: string) {
  const download = vi.fn<(fileName: string, text: string) => void>();
  const view = renderApp({ hash, download, storage: null });
  return { ...view, download };
}

async function upload(user: User, file: File): Promise<void> {
  await user.upload(importInput(), file);
}

async function expectApplianceNames(names: readonly string[]): Promise<void> {
  await goTo('#/appliances', 'Appliances');
  const list = screen.getByRole('main');
  for (const name of names) expect(within(list).getAllByText(name).length).toBeGreaterThan(0);
}

function lockedStorage() {
  return createThrowingStorage(
    { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
    { [SNAPSHOT_STORAGE_KEY]: '{not json' }
  );
}

async function renderLockedSettings(user: User) {
  const storage = lockedStorage();
  const view = renderSettings({ storage, hash: '#/appliances' });
  await user.click(screen.getByRole('button', { name: 'Load Demo Data' }));
  await goTo('#/settings', 'Settings');
  storage.clearCalls();
  return { ...view, storage };
}

describe('Button labels (28.1)', () => {
  const OLD_LABELS = ['Export data', 'Reset to Demo Data'];
  it('names the Settings buttons "Export" and "Reset demo data" and no button uses an old label', async () => {
    renderSettings();
    expect(yourData().getByRole('button', { name: 'Export' })).toBeVisible();
    expect(yourData().getByRole('button', { name: 'Reset demo data' })).toBeVisible();
    for (const name of OLD_LABELS) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });
  it('in a locked session has the Settings "Export" and the 20.5 banner "Export", and no old label', async () => {
    const user = userEvent.setup();
    await renderLockedSettings(user);
    const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
    expect(notifications.getByRole('button', { name: 'Export' })).toBeEnabled();
    expect(yourData().getByRole('button', { name: 'Export' })).toBeEnabled();
    expect(yourData().getByRole('button', { name: 'Reset demo data' })).toBeVisible();
    for (const name of OLD_LABELS) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });
});
describe('Export (22.1–22.7)', () => {
  it('downloads the document of the in-memory data under the local-date name and announces it', async () => {
    const user = userEvent.setup();
    const { download, storage } = renderSettings();
    storage.clearCalls();
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(1);
    const [fileName, text] = download.mock.calls[0] ?? [];
    expect(fileName).toBe(localFileName());
    expect(fileName).toMatch(/^plugwise-\d{4}-\d{2}-\d{2}\.json$/);
    expect(text).toBe(exportText(DEMO_DATA));
    expect(yourData().getByText(`Data exported as ${localFileName()}.`)).toBeVisible();
    await settleAnnouncements();
    expect(announcements('live-polite')).toContain(`Data exported as ${localFileName()}.`);
    // 22.6: nothing is stored or scheduled.
    expect(storage.calls).toEqual([]);
  });

  it('exports the loaded stored data, not Demo_Data, and schedules no write', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(IMPORTED) });
    const { download } = renderSettings({ storage, timers: manual.timers });
    storage.clearCalls();
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(download.mock.calls[0]?.[1]).toBe(exportText(IMPORTED));
    expect(manual.pendingCount).toBe(0);
    expect(storage.calls).toEqual([]);
  });

  it('shows the failure message and changes nothing when the download throws (22.7)', async () => {
    const user = userEvent.setup();
    const { download, storage } = renderSettings();
    download.mockImplementation(() => {
      throw new Error(SECRET);
    });
    storage.clearCalls();
    await user.click(yourData().getByRole('button', { name: 'Export' }));
    expect(yourData().getByText(EXPORT_FAILED)).toBeVisible();
    await settleAnnouncements();
    expect(announcements('live-assertive')).toContain(EXPORT_FAILED);
    expect(document.body.textContent).not.toContain(SECRET);
    expect(storage.calls).toEqual([]);
    await expectApplianceNames(['AC', 'Laptop', 'LED lamp']);
  });

  it('is disabled with an explanation while the in-memory data fails the data check (D-26)', () => {
    const invalid: PersistedData = {
      ...DEMO_DATA,
      appliances: [{ ...DEMO_DATA.appliances[0]!, powerWatts: -1 }],
    };
    const download = vi.fn();
    renderWithProviders(
      <ExportEnvironmentContext value={{ now: fixedClock, download }}>
        <SettingsPage />
      </ExportEnvironmentContext>,
      { data: invalid }
    );
    const button = yourData().getByRole('button', { name: 'Export' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/did not pass the data check/);
    expect(download).not.toHaveBeenCalled();
  });

  it('is wired to the "Export" button of the 20.5 warning, which no longer navigates', async () => {
    const user = userEvent.setup();
    const { download } = renderWithoutStorage('#/dashboard');
    const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
    await user.click(notifications.getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(exportText(DEMO_DATA));
    expect(window.location.hash).toBe('#/dashboard');
  });

  it('shows an error banner above the page when the banner export fails', async () => {
    const user = userEvent.setup();
    const { download } = renderWithoutStorage('#/dashboard');
    download.mockImplementation(() => {
      throw new Error('blocked');
    });
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(within(screen.getByRole('main')).getByText(EXPORT_FAILED)).toBeVisible();
  });
});

describe('browser download (22.1, 32.5)', () => {
  it('builds a JSON Blob, clicks a temporary anchor and revokes the URL later', async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:plugwise-test');
    const revokeObjectURL = vi.fn<(url: string) => void>();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const clicked: { download: string; href: string }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push({ download: this.download, href: this.href });
    });
    try {
      downloadTextFile('plugwise-2025-01-31.json', '{"a":1}\n');
      expect(clicked).toEqual([
        { download: 'plugwise-2025-01-31.json', href: 'blob:plugwise-test' },
      ]);
      const blob = createObjectURL.mock.calls[0]?.[0];
      expect(blob?.type).toBe('application/json');
      expect(await blob?.text()).toBe('{"a":1}\n');
      expect(document.querySelector('a[download]')).toBeNull();
      expect(revokeObjectURL).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(revokeObjectURL).toHaveBeenCalledWith('blob:plugwise-test');
      });
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('Import (23, 24)', () => {
  it('asks for confirmation, names what is replaced and the counts, and Cancel changes nothing', async () => {
    const user = userEvent.setup();
    const { storage } = renderSettings();
    storage.clearCalls();
    await upload(user, jsonFile(validDocument()));
    const dialog = await screen.findByRole('dialog', { name: 'Replace all data?' });
    expect(dialog).toHaveTextContent(
      /replaces all your current appliances, settings and scenarios/
    );
    expect(dialog).toHaveTextContent('2 appliances and 1 scenario');
    expect(dialog).not.toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Export current data first' })).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(importInput().value).toBe('');
    expect(screen.queryByText(IMPORT_SUCCESS)).toBeNull();
    expect(storage.calls).toEqual([]);
    await expectApplianceNames(['AC', 'Laptop', 'LED lamp']);
  });

  it('Escape cancels the confirmation and discards the file', async () => {
    const user = userEvent.setup();
    renderSettings();
    await upload(user, jsonFile(validDocument()));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(IMPORT_SUCCESS)).toBeNull();
    await expectApplianceNames(['AC', 'Laptop', 'LED lamp']);
  });

  it('confirming replaces the data, shows and announces the counts and persists through the normal path', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const { storage } = renderSettings({ timers: manual.timers });
    await upload(user, jsonFile(validDocument()));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yourData().getByText(IMPORT_SUCCESS)).toBeVisible();
    expect(yourData().queryByText(new RegExp(LOCKED_CHANGE_NOT_SAVED_MESSAGE))).toBeNull();
    await settleAnnouncements();
    expect(announcements('live-polite')).toEqual([IMPORT_SUCCESS]);
    expect(importInput().value).toBe('');
    manual.runAll();
    const stored = JSON.parse(storage.peek(SNAPSHOT_STORAGE_KEY) ?? 'null') as PersistedData | null;
    expect(stored?.appliances.map(({ id }) => id)).toEqual(['imp-1', 'imp-2']);
    expect(stored?.isDemoData).toBe(false);
    expect(stored?.settings.isExampleTariff).toBe(false);
    await expectApplianceNames(['Fridge', 'Fan']);
    expect(screen.queryByText('LED lamp')).toBeNull();
  });

  it('"Export current data first" downloads the pre-import data and keeps the dialog open', async () => {
    const user = userEvent.setup();
    const { download } = renderSettings();
    await upload(user, jsonFile(validDocument()));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Export current data first' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[1]).toBe(exportText(DEMO_DATA));
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByText(`Data exported as ${localFileName()}.`)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }));
    expect(yourData().getByText(IMPORT_SUCCESS)).toBeVisible();
  });

  it('counts one appliance and one scenario in the singular', async () => {
    const user = userEvent.setup();
    renderSettings();
    const document = validDocument({
      appliances: [IMPORTED.appliances[0]],
      scenarios: [{ ...IMPORTED.scenarios[0], applianceOverrides: {} }],
    });
    await upload(user, jsonFile(document));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' })
    );
    expect(
      yourData().getByText('Import complete: 1 appliance and 1 scenario imported.')
    ).toBeVisible();
  });

  it('accepts a valid file with no appliances and no scenarios (23.14)', async () => {
    const user = userEvent.setup();
    renderSettings();
    await upload(user, jsonFile(validDocument({ appliances: [], scenarios: [] })));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' })
    );
    expect(
      yourData().getByText('Import complete: 0 appliances and 0 scenarios imported.')
    ).toBeVisible();
  });

  it('treats a pending import as an Unsaved_Change until it is confirmed or cancelled', async () => {
    const user = userEvent.setup();
    let unsaved: UnsavedChangesReader | null = null;
    function Probe() {
      unsaved = useUnsavedChanges();
      return null;
    }
    renderWithProviders(
      <>
        <SettingsPage />
        <Probe />
      </>
    );
    expect(unsaved!.hasUnsavedChanges()).toBe(false);
    await upload(user, jsonFile(validDocument()));
    await screen.findByRole('dialog');
    expect(unsaved!.hasUnsavedChanges()).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(unsaved!.hasUnsavedChanges()).toBe(false);
    await upload(user, jsonFile(validDocument()));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' })
    );
    expect(unsaved!.hasUnsavedChanges()).toBe(false);
  });
});

describe('Import rejections (23.2–23.17)', () => {
  const rejectionCases: readonly [string, () => File, string, readonly string[]][] = [
    ['invalid JSON', () => jsonFile('{not json'), NOT_JSON_SUMMARY, []],
    ['blank file', () => jsonFile('  \n '), NOT_JSON_SUMMARY, []],
    ['empty file', () => jsonFile(''), NOT_JSON_SUMMARY, []],
    [
      'missing version',
      () => jsonFile({ ...validDocument(), version: undefined }),
      'The file cannot be imported.',
      ['version: Version must be "1.0".'],
    ],
    [
      'unsupported version',
      () => jsonFile(validDocument({ version: '2.0' })),
      'The file cannot be imported.',
      ['version: Version must be "1.0".'],
    ],
    [
      'top-level array',
      () => jsonFile('[]'),
      'The file cannot be imported.',
      ['$: Data must be a JSON object.'],
    ],
    [
      'nested forbidden key',
      () => jsonFile('{"version":"1.0","appliances":[{"__proto__":{}}]}'),
      'The file contains a disallowed key.',
      ['appliances[0].__proto__: This key is not allowed anywhere in the data.'],
    ],
    [
      'missing field',
      () => jsonFile({ ...validDocument(), settings: undefined }),
      'The file cannot be imported.',
      [],
    ],
    [
      'numeric string',
      () =>
        jsonFile(
          validDocument({
            appliances: [{ ...IMPORTED.appliances[0], powerWatts: SECRET }, IMPORTED.appliances[1]],
          })
        ),
      'The file cannot be imported.',
      ['appliances[0].powerWatts: '],
    ],
    [
      'duplicate appliance ids',
      () =>
        jsonFile(validDocument({ appliances: [IMPORTED.appliances[0], IMPORTED.appliances[0]] })),
      'The file cannot be imported.',
      [],
    ],
    [
      'unknown override id',
      () =>
        jsonFile(
          validDocument({
            scenarios: [
              { ...IMPORTED.scenarios[0], applianceOverrides: { nobody: { quantity: 1 } } },
            ],
          })
        ),
      'The file cannot be imported.',
      [],
    ],
    [
      'forbidden override key',
      () =>
        jsonFile(
          validDocument({
            scenarios: [
              { ...IMPORTED.scenarios[0], applianceOverrides: { 'imp-1': { powerWatts: 1 } } },
            ],
          })
        ),
      'The file cannot be imported.',
      [],
    ],
    [
      'more than 200 appliances',
      () =>
        jsonFile(
          validDocument({
            appliances: Array.from({ length: 201 }, (_, index) => ({
              ...IMPORTED.appliances[0],
              id: `many-${index}`,
            })),
            scenarios: [],
          })
        ),
      'The file cannot be imported.',
      [],
    ],
  ];

  it.each(rejectionCases)(
    '%s: shows path-keyed errors without values and changes nothing',
    async (_name, makeFile, summary, expectedItems) => {
      const user = userEvent.setup();
      const manual = createManualTimers();
      const { storage } = renderSettings({ timers: manual.timers });
      storage.clearCalls();
      await upload(user, makeFile());
      const banner = (await yourData().findByText(summary)).closest<HTMLElement>('[data-tone]');
      expect(banner).not.toBeNull();
      expect(within(banner!).getByText('Your data was not changed.')).toBeVisible();
      for (const item of expectedItems) {
        expect(within(banner!).getByText((text) => text.startsWith(item))).toBeVisible();
      }
      if (expectedItems.length === 0 && summary === 'The file cannot be imported.') {
        expect(within(banner!).getAllByRole('listitem').length).toBeGreaterThan(0);
      }
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByText(IMPORT_SUCCESS)).toBeNull();
      expect(document.body.textContent).not.toContain(SECRET);
      expect(importInput().value).toBe('');
      expect(importInput()).toHaveAttribute('aria-invalid', 'true');
      await settleAnnouncements();
      expect(announcements('live-assertive')).toContain(summary);
      expect(manual.pendingCount).toBe(0);
      expect(storage.calls).toEqual([]);
      await expectApplianceNames(['AC', 'Laptop', 'LED lamp']);
    }
  );

  it('lists at most 20 errors and then "and N more"', async () => {
    const user = userEvent.setup();
    renderSettings();
    const broken = Array.from({ length: 30 }, (_, index) => ({
      ...IMPORTED.appliances[0],
      id: `bad-${index}`,
      powerWatts: -1,
    }));
    await upload(user, jsonFile(validDocument({ appliances: broken, scenarios: [] })));
    const banner = (
      await yourData().findByText('The file cannot be imported.')
    ).closest<HTMLElement>('[data-tone]');
    expect(within(banner!).getAllByRole('listitem')).toHaveLength(20);
    expect(within(banner!).getByText('and 10 more')).toBeVisible();
  });

  it('rejects an oversized file by its size alone, before reading it (23.3)', async () => {
    const user = userEvent.setup();
    renderSettings();
    const file = jsonFile(validDocument());
    const text = vi.spyOn(file, 'text');
    Object.defineProperty(file, 'size', { value: MAX_IMPORT_FILE_BYTES + 1 });
    await upload(user, file);
    expect(await yourData().findByText('The file is larger than the 5 MB limit.')).toBeVisible();
    expect(text).not.toHaveBeenCalled();
    expect(yourData().queryAllByRole('listitem')).toHaveLength(0);
  });

  it('accepts a file of exactly the size limit for reading (23.3 boundary)', async () => {
    const user = userEvent.setup();
    renderSettings();
    const file = jsonFile(validDocument());
    Object.defineProperty(file, 'size', { value: MAX_IMPORT_FILE_BYTES });
    await upload(user, file);
    expect(await screen.findByRole('dialog')).toBeVisible();
  });

  it('reports a file the browser cannot read (23.12)', async () => {
    const user = userEvent.setup();
    renderSettings();
    const file = jsonFile(validDocument());
    vi.spyOn(file, 'text').mockRejectedValue(new Error(SECRET));
    await upload(user, file);
    expect(await yourData().findByText('The file could not be read.')).toBeVisible();
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it('rejects a file that is not JSON even with another extension', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderSettings();
    await user.upload(
      importInput(),
      new File(['plain text, not data'], 'notes.txt', { type: 'text/plain' })
    );
    expect(await yourData().findByText(NOT_JSON_SUMMARY)).toBeVisible();
  });

  it('keeps import available: a valid file chosen after a rejection works', async () => {
    const user = userEvent.setup();
    renderSettings();
    await upload(user, jsonFile('{not json'));
    await yourData().findByText(NOT_JSON_SUMMARY);
    await upload(user, jsonFile(validDocument()));
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(yourData().queryByText(NOT_JSON_SUMMARY)).toBeNull();
  });
});

describe('Reset to Demo Data (26)', () => {
  const MODIFIED: PersistedData = { ...IMPORTED };

  async function openReset(user: User): Promise<HTMLElement> {
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    return screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
  }

  it('states what is replaced, focuses Cancel, and Cancel or Escape change nothing (26.1, 26.5)', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(MODIFIED) });
    renderSettings({ storage });
    storage.clearCalls();
    const dialog = await openReset(user);
    expect(dialog).toHaveTextContent(
      /replaces all your current appliances, settings and scenarios/
    );
    expect(dialog).toHaveTextContent(/unsaved simulation is discarded/);
    expect(dialog).not.toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Cancel', 'Export current data first', 'Reset to demo data']);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yourData().getByRole('button', { name: 'Reset demo data' })).toHaveFocus();
    await openReset(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yourData().queryByText('Demo data loaded.')).toBeNull();
    expect(storage.calls).toEqual([]);
    await expectApplianceNames(['Fridge', 'Fan']);
  });

  it('"Export current data first" downloads the current data and keeps the dialog open (26.6)', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(MODIFIED) });
    const { download } = renderSettings({ storage });
    const dialog = await openReset(user);
    await user.click(within(dialog).getByRole('button', { name: 'Export current data first' }));
    expect(download.mock.calls[0]?.[1]).toBe(exportText(MODIFIED));
    expect(screen.getByRole('dialog')).toBe(dialog);
    await expectApplianceNames(['Fridge', 'Fan']);
  });

  it('confirming loads Demo_Data, announces it, stays on Settings and focuses the heading (26.2–26.7)', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(MODIFIED) });
    renderSettings({ storage, timers: manual.timers });
    const dialog = await openReset(user);
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(yourData().getByText('Demo data loaded.')).toBeVisible();
    expect(yourData().queryByText(new RegExp(LOCKED_CHANGE_NOT_SAVED_MESSAGE))).toBeNull();
    expect(window.location.hash).toBe('#/settings');
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toHaveFocus();
    });
    await settleAnnouncements();
    expect(announcements('live-polite')).toEqual(['Demo data loaded.']);
    // 26.4: the example tariff flag is set again.
    expect(screen.getByText('Example tariff')).toBeVisible();
    manual.runAll();
    const stored = JSON.parse(storage.peek(SNAPSHOT_STORAGE_KEY) ?? 'null') as PersistedData;
    expect(stored.isDemoData).toBe(true);
    expect(stored.settings).toEqual(DEMO_DATA.settings);
    expect(stored.appliances.map(({ name }) => name)).toEqual(['AC', 'Laptop', 'LED lamp']);
    expect(stored.scenarios).toEqual([]);
    await expectApplianceNames(['AC', 'Laptop', 'LED lamp']);
  });

  it('replaces data even when the state still holds the Demo_Data object itself', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const { storage } = renderSettings({ timers: manual.timers });
    storage.clearCalls();
    const dialog = await openReset(user);
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));
    expect(yourData().getByText('Demo data loaded.')).toBeVisible();
    manual.runAll();
    expect(storage.callsOf('setItem')).toHaveLength(1);
  });
});

describe('Locked session (21.11, D-26)', () => {
  it('keeps Export enabled and downloads the in-memory data without touching storage', async () => {
    const user = userEvent.setup();
    const { download, storage } = await renderLockedSettings(user);
    const button = yourData().getByRole('button', { name: 'Export' });
    expect(button).toBeEnabled();
    await user.click(button);
    expect(download.mock.calls[0]?.[1]).toBe(exportText(DEMO_DATA));
    const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
    await user.click(notifications.getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(2);
    expect(storage.calls).toEqual([]);
  });

  it('states in the import dialog that the result is not saved, then adds the 21.11(ii) text to the message', async () => {
    const user = userEvent.setup();
    const { storage } = await renderLockedSettings(user);
    await upload(user, jsonFile(validDocument()));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }));
    const message = `${IMPORT_SUCCESS} ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}`;
    expect(yourData().getByText(message)).toBeVisible();
    await settleAnnouncements();
    expect(announcements('live-polite')).toEqual([message]);
    expect(storage.calls).toEqual([]);
    await expectApplianceNames(['Fridge', 'Fan']);
    expect(storage.calls).toEqual([]);
  });

  it('does the same for a reset, and the session stays locked', async () => {
    const user = userEvent.setup();
    const { storage } = await renderLockedSettings(user);
    await upload(user, jsonFile(validDocument()));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' })
    );
    await user.click(yourData().getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
    expect(dialog).toHaveTextContent(LOCKED_RESULT_NOT_SAVED_MESSAGE);
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));
    const message = `Demo data loaded. ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}`;
    expect(yourData().getByText(message)).toBeVisible();
    await settleAnnouncements();
    expect(announcements('live-polite')).toContain(message);
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.calls).toEqual([]);
    expect(
      within(screen.getByRole('region', { name: 'Notifications' })).getAllByText(
        /Changes are not being saved|Saved data could not be read/
      ).length
    ).toBeGreaterThan(0);
  });
});
