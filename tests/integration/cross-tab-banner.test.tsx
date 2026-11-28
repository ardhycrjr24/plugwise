/**
 * Cross-tab conflict banner and replace dialog (Task 22.2; requirements 40.3, 40.4, 40.5, 40.9,
 * 40.11, 33.8; D-19, D-22, D-26). Uses the real `createPersistenceController` and storage doubles;
 * a locked session is tested by the absence of a controller. Task 22.5's `cross-tab.test.tsx`
 * extends this at application level.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BACKUP_FAILED_EXPORT_MESSAGE,
  BACKUP_FAILED_MESSAGE,
  CROSS_TAB_CONFLICT_MESSAGE,
  REPLACE_UNAVAILABLE_MESSAGE,
  useAppliances,
  usePersistenceHostBinding,
  usePersistenceSync,
} from '@/app/hooks';
import { useAppDispatch } from '@/app/hooks/use-app-dispatch';
import type { SessionPersistence } from '@/app/contexts/session-persistence';
import { createLateBoundPersistenceHost } from '@/app/persistence-host';
import { CrossTabConflictBanner } from '@/components/layout/cross-tab-conflict-banner';
import { ReplaceSavedDataDialog } from '@/components/layout/replace-saved-data-dialog';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot, canExport, serializeSnapshot } from '@/domain/serialization/snapshot';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  createPersistenceController,
  systemTimers,
  type PersistenceController,
} from '@/services/persistence-controller';
import { createThrowingStorage } from '../support/memory-storage';
import { renderWithProviders } from '../support/render-with-providers';

const NOW = '2025-03-04T05:06:07.000Z';
const SENTINEL = 'SENTINEL-secret-7731';
const FIRST_APPLIANCE = DEMO_DATA.appliances[0]!;
const EXTRA = { ...FIRST_APPLIANCE, id: 'extra-1', name: 'Extra appliance' };
const OTHER_TAB_DATA: PersistedData = { ...DEMO_DATA, appliances: [FIRST_APPLIANCE] };
const OTHER_TAB_RAW = serializeSnapshot(buildSnapshot(OTHER_TAB_DATA, '2025-03-04T09:00:00.000Z'));
const UNREADABLE_RAW = `not json ${SENTINEL}`;
/** Fails the snapshot check, so `canExport` is false (22.5 canExport=false case). */
const INVALID_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: [{ ...FIRST_APPLIANCE, powerWatts: -1 }],
};

type Storage = ReturnType<typeof createThrowingStorage>;

function Harness({
  session,
  binding,
  onExport,
}: {
  session: SessionPersistence | null;
  binding: ReturnType<typeof createLateBoundPersistenceHost>;
  onExport: () => void;
}) {
  usePersistenceSync(session);
  usePersistenceHostBinding(binding);
  const appliances = useAppliances();
  const dispatch = useAppDispatch();
  return (
    <>
      <CrossTabConflictBanner onExport={onExport} />
      <output data-testid="count">{appliances.length}</output>
      <button
        type="button"
        onClick={() => {
          dispatch({ type: 'applianceAdded', appliance: EXTRA });
        }}
      >
        Add appliance
      </button>
    </>
  );
}

interface SetupOptions {
  readonly data?: PersistedData;
  readonly mode?: 'normal' | 'locked' | 'noController';
  /** Real controller in a state where the session is nevertheless locked (must stay inert). */
  readonly lockedWithController?: boolean;
}

function setup(options: SetupOptions = {}) {
  const mode = options.mode ?? 'normal';
  const storage: Storage = createThrowingStorage(null);
  createSnapshotRepository(storage).write(DEMO_DATA, NOW);
  const binding = createLateBoundPersistenceHost();
  const controller = createPersistenceController({
    repository: createSnapshotRepository(storage),
    storage,
    clock: () => new Date(NOW),
    timers: systemTimers,
    initialStatus: 'ok',
    initialRaw: storage.peek(SNAPSHOT_STORAGE_KEY),
    host: binding.host,
  });
  const session: SessionPersistence | null =
    mode === 'normal'
      ? { mode: 'normal', controller }
      : mode === 'locked'
        ? { mode: 'locked' }
        : null;
  const hasStore = mode === 'normal' || options.lockedWithController === true;
  const onExport = vi.fn();
  const view = renderWithProviders(
    <Harness session={session} binding={binding} onExport={onExport} />,
    {
      data: options.data,
      persistence: mode === 'locked' ? 'sessionLocked' : 'normal',
      persistenceStore: hasStore ? controller : null,
    }
  );
  return { ...view, storage, controller, onExport };
}

/** The `storage` event another tab causes; jsdom cannot build one with a custom storage area. */
function storageEventFor(storage: Storage): Event {
  return Object.assign(new Event('storage'), { key: SNAPSHOT_STORAGE_KEY, storageArea: storage });
}

/** An unreadable value from another tab starts a conflict at once (40.3). */
function enterUnreadableConflict(storage: Storage, controller: PersistenceController) {
  storage.inner.setItem(SNAPSHOT_STORAGE_KEY, UNREADABLE_RAW);
  const detach = controller.attachWindowListeners(window);
  act(() => {
    window.dispatchEvent(storageEventFor(storage));
  });
  detach();
}

/** A valid foreign value plus an Unsaved_Change in this tab is a conflict too (40.3, 40.7). */
async function enterValidConflict(storage: Storage, controller: PersistenceController) {
  fireEvent.click(screen.getByRole('button', { name: 'Add appliance' }));
  storage.inner.setItem(SNAPSHOT_STORAGE_KEY, OTHER_TAB_RAW);
  act(() => {
    controller.flush();
  });
  await screen.findByRole('region', { name: 'Data changed in another tab' });
}

const snapshotWrites = (storage: Storage): number =>
  storage.callsOf('setItem').filter((call) => call.key === SNAPSHOT_STORAGE_KEY).length;
const bannerRegion = (): HTMLElement =>
  screen.getByRole('region', { name: 'Data changed in another tab' });
const assertiveTexts = (): string[] =>
  within(screen.getByTestId('live-assertive'))
    .queryAllByText(/.+/)
    .map((node) => node.textContent ?? '');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CrossTabConflictBanner', () => {
  it('renders nothing without a conflict and appears on an unreadable foreign value', async () => {
    const { controller, storage } = setup();
    expect(screen.queryByRole('region', { name: 'Data changed in another tab' })).toBeNull();
    enterUnreadableConflict(storage, controller);
    expect(await screen.findByText(CROSS_TAB_CONFLICT_MESSAGE)).toBeInTheDocument();
  });

  it('has exactly two controls, no dismiss, and announces its text once and assertively', async () => {
    const { controller, storage, rerender } = setup();
    enterUnreadableConflict(storage, controller);
    const banner = await screen.findByRole('region', { name: 'Data changed in another tab' });
    expect(
      within(banner)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(['Load latest data', "Replace saved data with this tab's version"]);
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([CROSS_TAB_CONFLICT_MESSAGE]);
    });
    rerender(<div />);
    expect(assertiveTexts().filter((text) => text === CROSS_TAB_CONFLICT_MESSAGE)).toHaveLength(1);
  });

  it('"Load latest data" loads the other tab data, ends the conflict and writes nothing', async () => {
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    expect(screen.getByTestId('count')).toHaveTextContent(String(DEMO_DATA.appliances.length + 1));
    storage.clearCalls();
    fireEvent.click(screen.getByRole('button', { name: 'Load latest data' }));
    expect(screen.getByTestId('count')).toHaveTextContent(String(OTHER_TAB_DATA.appliances.length));
    expect(screen.queryByRole('region', { name: 'Data changed in another tab' })).toBeNull();
    expect(storage.callsOf('setItem')).toEqual([]);
  });

  it('leaves the banner after "Load latest data" cannot read storage, and a retry is allowed', async () => {
    const { controller, storage } = setup();
    enterUnreadableConflict(storage, controller);
    await screen.findByRole('region', { name: 'Data changed in another tab' });
    storage.failOn = { methods: ['getItem'] };
    const loadLatest = vi.spyOn(controller, 'loadLatest');
    fireEvent.click(screen.getByRole('button', { name: 'Load latest data' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load latest data' }));
    expect(loadLatest).toHaveBeenCalledTimes(2);
    expect(bannerRegion()).toBeInTheDocument();
  });

  it('calls loadLatest once for a double activation before the result renders', async () => {
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    const loadLatest = vi.spyOn(controller, 'loadLatest');
    const button = screen.getByRole('button', { name: 'Load latest data' });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(loadLatest).toHaveBeenCalledTimes(1);
  });
});

describe('ReplaceSavedDataDialog through the banner', () => {
  async function openDialog() {
    fireEvent.click(
      screen.getByRole('button', { name: "Replace saved data with this tab's version" })
    );
    return screen.findByRole('dialog');
  }

  it('needs confirmation: Cancel and Escape close it without a controller call or write', async () => {
    const user = userEvent.setup();
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    const replace = vi.spyOn(controller, 'replaceSavedDataWithThisTab');
    storage.clearCalls();
    const dialog = await openDialog();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(dialog).toHaveTextContent('replaced and lost');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await openDialog();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(bannerRegion()).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });

  it('confirming writes this tab snapshot, closes the dialog and removes the banner', async () => {
    const user = userEvent.setup();
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    const replace = vi.spyOn(controller, 'replaceSavedDataWithThisTab');
    const dialog = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Replace saved data' }));
    expect(replace).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Data changed in another tab' })).toBeNull();
    const stored: unknown = JSON.parse(storage.peek(SNAPSHOT_STORAGE_KEY) ?? 'null');
    expect(stored).toMatchObject({ appliances: expect.arrayContaining([{ ...EXTRA }]) });
    expect(controller.getState().conflict).toBeNull();
  });

  it('operates by keyboard: Enter opens it, Tab reaches Replace, Enter confirms', async () => {
    const user = userEvent.setup();
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    screen.getByRole('button', { name: "Replace saved data with this tab's version" }).focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Replace saved data' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(controller.getState().conflict).toBeNull();
  });

  it('calls the controller once for a double activation of Replace', async () => {
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    const replace = vi.spyOn(controller, 'replaceSavedDataWithThisTab');
    const dialog = await openDialog();
    const confirm = within(dialog).getByRole('button', { name: 'Replace saved data' });
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('keeps the conflict when storage is unavailable, closes the dialog and says nothing was replaced', async () => {
    const { controller, storage } = setup();
    enterUnreadableConflict(storage, controller);
    await screen.findByRole('region', { name: 'Data changed in another tab' });
    storage.failOn = { methods: ['getItem'] };
    const replace = vi.spyOn(controller, 'replaceSavedDataWithThisTab');
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace saved data' }));
    expect(replace).toHaveReturnedWith({ ok: false, reason: 'unavailable' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(controller.getState().conflict).not.toBeNull();
    expect(bannerRegion()).toHaveTextContent(CROSS_TAB_CONFLICT_MESSAGE);
    expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE_RAW);
    // The exact, non-sensitive text is shown in the banner and announced once, assertively.
    expect(within(bannerRegion()).getByText(REPLACE_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(REPLACE_UNAVAILABLE_MESSAGE).toBe(
      'Saved data could not be verified. Nothing was replaced.'
    );
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([CROSS_TAB_CONFLICT_MESSAGE, REPLACE_UNAVAILABLE_MESSAGE]);
    });
    expect(document.body.textContent).not.toContain(SENTINEL);
    // Starting another action clears the message; the conflict controls stay available.
    fireEvent.click(screen.getByRole('button', { name: 'Load latest data' }));
    expect(within(bannerRegion()).queryByText(REPLACE_UNAVAILABLE_MESSAGE)).toBeNull();
    expect(controller.getState().conflict).not.toBeNull();
  });
  it('on a quota failure the write path of 20.5 applies: dialog closed, status failing', async () => {
    const { controller, storage } = setup();
    await enterValidConflict(storage, controller);
    storage.failOn = {
      methods: ['setItem'],
      keys: [SNAPSHOT_STORAGE_KEY],
      error: () => new DOMException('full', 'QuotaExceededError'),
    };
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace saved data' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(controller.getState().status).toBe('failing');
    expect(controller.getState().conflict).toBeNull();
  });
});

describe('backup failure (40.4, 40.5, D-26)', () => {
  it.each(['load', 'replace'] as const)(
    'with exportable data, %s keeps the conflict, shows the export message and action',
    async (action) => {
      const user = userEvent.setup();
      const { controller, storage, onExport } = setup();
      enterUnreadableConflict(storage, controller);
      await screen.findByRole('region', { name: 'Data changed in another tab' });
      storage.failOn = { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] };
      storage.clearCalls();
      const errorSpy = vi.spyOn(console, 'error');
      const warnSpy = vi.spyOn(console, 'warn');
      if (action === 'load') {
        fireEvent.click(screen.getByRole('button', { name: 'Load latest data' }));
      } else {
        fireEvent.click(
          screen.getByRole('button', { name: "Replace saved data with this tab's version" })
        );
        const dialog = await screen.findByRole('dialog');
        await user.click(within(dialog).getByRole('button', { name: 'Replace saved data' }));
        expect(screen.queryByRole('dialog')).toBeNull();
      }
      expect(
        await within(bannerRegion()).findByText(BACKUP_FAILED_EXPORT_MESSAGE)
      ).toBeInTheDocument();
      expect(controller.getState().conflict?.notice).toBe('backupFailed');
      expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(UNREADABLE_RAW);
      expect(storage.inner.has(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(false);
      expect(snapshotWrites(storage)).toBe(0);
      await user.click(within(bannerRegion()).getByRole('button', { name: 'Export data' }));
      expect(onExport).toHaveBeenCalledTimes(1);
      // Both conflict controls stay available (design §7.1) and no Session_Lock appears.
      expect(
        within(bannerRegion()).getByRole('button', { name: 'Load latest data' })
      ).toBeEnabled();
      expect(screen.queryByRole('alert', { name: /not saved/i })).toBeNull();
      await waitFor(() => {
        expect(assertiveTexts()).toEqual([
          CROSS_TAB_CONFLICT_MESSAGE,
          BACKUP_FAILED_EXPORT_MESSAGE,
        ]);
      });
      // No stored raw value or error text reaches the DOM or the console.
      expect(document.body.textContent).not.toContain(SENTINEL);
      for (const spy of [errorSpy, warnSpy]) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain(SENTINEL);
      }
    }
  );

  it('without exportable data shows the short message and nothing that offers an export', async () => {
    const { controller, storage } = setup({ data: INVALID_DATA });
    expect(canExport(INVALID_DATA)).toBe(false);
    enterUnreadableConflict(storage, controller);
    await screen.findByRole('region', { name: 'Data changed in another tab' });
    storage.failOn = { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] };
    fireEvent.click(screen.getByRole('button', { name: 'Load latest data' }));
    const banner = bannerRegion();
    expect(await within(banner).findByText(BACKUP_FAILED_MESSAGE)).toBeInTheDocument();
    expect(banner).not.toHaveTextContent('Export your data to keep a copy.');
    for (const element of [banner, ...banner.querySelectorAll('*')]) {
      expect(element.getAttribute('aria-label') ?? '').not.toMatch(/export/i);
      expect(element.getAttribute('title') ?? '').not.toMatch(/export/i);
    }
    expect(banner.textContent).not.toMatch(/export/i);
    expect(within(banner).queryByRole('button', { name: /export/i })).toBeNull();
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([CROSS_TAB_CONFLICT_MESSAGE, BACKUP_FAILED_MESSAGE]);
    });
  });
});

describe('ReplaceSavedDataDialog outside a conflict', () => {
  it('treats noConflict as a no-op: closes and touches no storage', () => {
    const { controller, storage } = setup();
    storage.clearCalls();
    const onClose = vi.fn();
    const replace = vi.spyOn(controller, 'replaceSavedDataWithThisTab');
    renderWithProviders(<ReplaceSavedDataDialog onClose={onClose} />, {
      persistenceStore: controller,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Replace saved data' }));
    expect(replace).toHaveReturnedWith({ ok: false, reason: 'noConflict' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(storage.calls).toEqual([]);
  });
});

describe('sessions without conflict controls (40.11)', () => {
  it.each([
    ['locked session', { mode: 'locked' }],
    [
      'locked session even with a controller object',
      { mode: 'locked', lockedWithController: true },
    ],
    ['normal session without a controller', { mode: 'noController' }],
  ] as const)('renders nothing and calls nothing in a %s', async (_name, options) => {
    const { controller, storage } = setup(options);
    const loadLatest = vi.spyOn(controller, 'loadLatest');
    const replace = vi.spyOn(controller, 'replaceSavedDataWithThisTab');
    if ('lockedWithController' in options) enterUnreadableConflict(storage, controller);
    storage.clearCalls();
    // Give any wrongly mounted banner time to render and announce.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Data changed in another tab' })).toBeNull();
    expect(screen.queryByRole('button', { name: /load latest data/i })).toBeNull();
    expect(assertiveTexts()).toEqual([]);
    expect(loadLatest).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(storage.calls).toEqual([]);
  });
});
