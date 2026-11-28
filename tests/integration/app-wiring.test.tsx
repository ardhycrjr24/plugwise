/**
 * Task 22.3: application wiring through the real root (`renderApp` runs the same `prepareApp` and
 * `App` as `main.tsx`). Routes, focus after navigation, Working_Scenario clearing, startup order,
 * recovery and locked wiring, normal-session persistence and listeners, storage unavailable, and
 * the React root error handling. Application-level persistence, cross-tab and recovery suites are
 * Tasks 22.5 and 22.6.
 */
import { readFileSync } from 'node:fs';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBrowserStorage } from '@/app/boot-app';
import {
  CROSS_TAB_CONFLICT_MESSAGE,
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
} from '@/app/hooks';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  createPersistenceController,
  type PersistenceTimers,
  type TimerHandle,
} from '@/services/persistence-controller';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage, createThrowingStorage } from '../support/memory-storage';
import { renderApp, setHash } from '../support/render-app';
vi.mock('@/pages/settings-page', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/pages/settings-page')>();
  return {
    ...actual,
    SettingsPage: () => {
      if (settingsFailure.isActive) throw new Error(ERROR_SENTINEL);
      return actual.SettingsPage();
    },
  };
});
// The controller is wrapped, not replaced, so normal sessions still get the real one.
vi.mock('@/services/persistence-controller', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/persistence-controller')>();
  return { ...actual, createPersistenceController: vi.fn(actual.createPersistenceController) };
});
const ERROR_SENTINEL = 'SENTINEL-ERR-22-3-a91c';
const settingsFailure = { isActive: false };
const consoleSpies = guardConsole();
beforeEach(() => {
  settingsFailure.isActive = false;
  vi.mocked(createPersistenceController).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
});
const UNREADABLE = '{not json';
const OTHER_TAB_RAW = serializeSnapshot(
  buildSnapshot(
    { ...DEMO_DATA, appliances: [DEMO_DATA.appliances[0]!] },
    '2025-03-04T09:00:00.000Z'
  )
);
const LISTENER_TYPES = ['storage', 'pagehide', 'visibilitychange', 'pageshow'];
/** Timers the test runs by hand, so the debounce needs no real or fake clock. */
function createManualTimers() {
  let nextHandle = 1;
  const pending = new Map<number, () => void>();
  const timers: PersistenceTimers = {
    // The controller treats the handle as opaque; a number stands in for the platform's type.
    setTimeout: (callback) => {
      const handle = nextHandle++;
      pending.set(handle, callback);
      return handle as unknown as TimerHandle;
    },
    clearTimeout: (handle) => {
      pending.delete(handle as unknown as number);
    },
  };
  return {
    timers,
    runAll: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      act(() => {
        callbacks.forEach((callback) => {
          callback();
        });
      });
    },
  };
}
function recoveryStorage() {
  return createThrowingStorage(
    { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
    {
      [SNAPSHOT_STORAGE_KEY]: UNREADABLE,
    }
  );
}
describe('routes and navigation', () => {
  it('index.html declares lang="en"', () => {
    expect(readFileSync('index.html', 'utf8')).toMatch(/<html lang="en">/);
  });
  it('replaces an empty hash with #/dashboard before the first render', () => {
    renderApp({ hash: '' });
    expect(window.location.hash).toBe('#/dashboard');
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
  it('does not move focus on first load, then moves it to the h1 after a link click', async () => {
    const user = userEvent.setup();
    renderApp({ hash: '#/dashboard' });
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
    const primary = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(primary).getByRole('link', { name: 'Appliances' }));
    const heading = await screen.findByRole('heading', { level: 1, name: 'Appliances' });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(document.title).toBe('Appliances — PlugWise');
  });
  it('navigates with the keyboard', async () => {
    const user = userEvent.setup();
    renderApp({ hash: '#/dashboard' });
    const primary = screen.getByRole('navigation', { name: 'Primary' });
    within(primary).getByRole('link', { name: 'Scenarios' }).focus();
    await user.keyboard('{Enter}');
    const heading = await screen.findByRole('heading', { level: 1, name: 'Scenarios' });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });
  it('follows the Dashboard link of the not-found page', async () => {
    const user = userEvent.setup();
    renderApp({ hash: '#/nope' });
    await user.click(screen.getByRole('link', { name: 'Go to Dashboard' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
  it('clears the Working_Scenario when leaving #/simulator', async () => {
    const user = userEvent.setup();
    renderApp({ hash: '#/simulator' });
    const include = screen.getByLabelText('Include in simulation: AC');
    await user.click(include);
    expect(include).not.toBeChecked();
    act(() => {
      setHash('#/appliances');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
    act(() => {
      setHash('#/simulator');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByLabelText('Include in simulation: AC')).toBeChecked();
  });
});
describe('page error isolation', () => {
  it('shows the fallback for one page, keeps the navigation, and recovers on navigation', async () => {
    const user = userEvent.setup();
    settingsFailure.isActive = true;
    renderApp({ hash: '#/settings' });
    expect(screen.getByText('An unexpected error occurred on this page.')).toBeVisible();
    const primary = screen.getByRole('navigation', { name: 'Primary' });
    expect(within(primary).getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    // Only the fixed `[PlugWise]` line reaches the console; React's own report is suppressed.
    expect(consoleSpies.error.mock.calls).toEqual([['[PlugWise]', 'PageErrorBoundary', 'Error']]);
    for (const spy of Object.values(consoleSpies)) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(ERROR_SENTINEL);
      spy.mockClear();
    }
    await user.click(within(primary).getByRole('link', { name: 'Dashboard' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    settingsFailure.isActive = false;
    await user.click(within(primary).getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });
});
describe('startup', () => {
  it('runs bootstrap (storage read) before anything is rendered', () => {
    const storage = createSpyStorage();
    const seenHeadings: number[] = [];
    const getItem = storage.getItem.bind(storage);
    storage.getItem = (key) => {
      seenHeadings.push(document.querySelectorAll('h1').length);
      return getItem(key);
    };
    renderApp({ storage });
    expect(seenHeadings.length).toBeGreaterThan(0);
    expect(seenHeadings[0]).toBe(0);
    expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
  });
  it('downloads the export from the banner action and stays on the page (Task 28.1)', async () => {
    const user = userEvent.setup();
    const download = vi.fn();
    renderApp({ storage: null, hash: '#/dashboard', download });
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0]?.[0]).toMatch(/^plugwise-\d{4}-\d{2}-\d{2}\.json$/);
    expect(window.location.hash).toBe('#/dashboard');
  });
  it('shows the persistent 20.5 warning when storage is unavailable, with no controller', () => {
    renderApp({ storage: null });
    const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
    expect(notifications.getByText(PERSISTENCE_WARNING_MESSAGE)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Export' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /dismiss/i })).toBeNull();
    expect(createPersistenceController).not.toHaveBeenCalled();
  });
  it('treats a throwing window.localStorage as no storage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getBrowserStorage()).toBeNull();
  });
  it('shows the dismissible unreadable-data notice after a successful backup', async () => {
    const user = userEvent.setup();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: UNREADABLE });
    renderApp({ storage });
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(UNREADABLE);
    await user.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(screen.queryByRole('button', { name: 'Dismiss notice' })).toBeNull();
  });
});
describe('recovery and locked session', () => {
  it('renders only the Recovery_Screen, then the locked app on "Load Demo Data"', async () => {
    const user = userEvent.setup();
    const storage = recoveryStorage();
    const listenerSpy = vi.spyOn(window, 'addEventListener');
    const documentSpy = vi.spyOn(document, 'addEventListener');
    renderApp({ storage, hash: '#/appliances' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Saved data could not be read' })
    ).toBeVisible();
    expect(document.title).toBe('Saved data could not be read — PlugWise');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(window.location.hash).toBe('#/appliances');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    storage.clearCalls();
    listenerSpy.mockClear();
    documentSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Load Demo Data' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
    const notifications = within(screen.getByRole('region', { name: 'Notifications' }));
    expect(notifications.getByText(LOCKED_SESSION_MESSAGE)).toBeVisible();
    expect(notifications.getByText(PERSISTENCE_WARNING_MESSAGE)).toBeVisible();
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
    expect(screen.getByText('AC')).toBeVisible();
    for (const type of LISTENER_TYPES) {
      expect(listenerSpy.mock.calls.filter(([t]) => t === type)).toEqual([]);
      expect(documentSpy.mock.calls.filter(([t]) => t === type)).toEqual([]);
    }
    for (const type of LISTENER_TYPES) {
      act(() => {
        window.dispatchEvent(new Event(type));
      });
    }
    expect(createPersistenceController).not.toHaveBeenCalled();
    expect(storage.calls).toEqual([]);
  });
});
describe('normal session', () => {
  it('registers each window listener once under StrictMode and removes them on unmount', () => {
    const adds = vi.spyOn(window, 'addEventListener');
    const removes = vi.spyOn(window, 'removeEventListener');
    const docAdds = vi.spyOn(document, 'addEventListener');
    const docRemoves = vi.spyOn(document, 'removeEventListener');
    const rendered = renderApp();
    const net = (type: string, add: typeof adds, remove: typeof removes): number =>
      add.mock.calls.filter(([t]) => t === type).length -
      remove.mock.calls.filter(([t]) => t === type).length;
    for (const type of ['storage', 'pagehide', 'pageshow']) {
      expect(net(type, adds, removes)).toBe(1);
    }
    expect(net('visibilitychange', docAdds, docRemoves)).toBe(1);
    rendered.unmount();
    for (const type of ['storage', 'pagehide', 'pageshow']) {
      expect(net(type, adds, removes)).toBe(0);
    }
    expect(net('visibilitychange', docAdds, docRemoves)).toBe(0);
  });
  it('writes a local change after the debounce and nothing at startup for stored data', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const storage = createSpyStorage();
    renderApp({ storage, hash: '#/appliances', timers: manual.timers });
    // Demo_Data is written once at startup (DP-14); later writes come from the controller.
    expect(storage.callsOf('setItem')).toHaveLength(1);
    storage.clearCalls();
    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    expect(storage.callsOf('setItem')).toEqual([]);
    manual.runAll();
    const writes = storage.callsOf('setItem');
    expect(writes).toHaveLength(1);
    expect(writes[0]?.key).toBe(SNAPSHOT_STORAGE_KEY);
    expect(JSON.parse(writes[0]?.value ?? '{}').appliances).toHaveLength(4);
  });
  it("loads another tab's data with one polite notice, a visible message and no write", async () => {
    const storage = createSpyStorage();
    renderApp({ storage });
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, OTHER_TAB_RAW);
    storage.clearCalls();
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), { key: SNAPSHOT_STORAGE_KEY, storageArea: storage })
      );
    });
    expect(await screen.findByText('Data was updated in another tab.')).toBeVisible();
    await waitFor(() => {
      expect(
        within(screen.getByTestId('live-polite')).getAllByText('Data was updated in another tab.')
      ).toHaveLength(1);
    });
    expect(storage.callsOf('setItem')).toEqual([]);
  });
  it('announces a cross-tab conflict exactly once', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const storage = createSpyStorage();
    renderApp({ storage, hash: '#/appliances', timers: manual.timers });
    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, OTHER_TAB_RAW);
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), { key: SNAPSHOT_STORAGE_KEY, storageArea: storage })
      );
    });
    const assertive = screen.getByTestId('live-assertive');
    await waitFor(() => {
      expect(within(assertive).getAllByText(CROSS_TAB_CONFLICT_MESSAGE)).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(within(assertive).getAllByText(CROSS_TAB_CONFLICT_MESSAGE)).toHaveLength(1);
  });
});
