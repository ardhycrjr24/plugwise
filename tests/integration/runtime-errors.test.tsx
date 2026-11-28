/**
 * Task 29.2: runtime error handling in the real application (28.1–28.6, 20.3). One page and the
 * shell header are replaced by modules that throw on demand; nothing else is replaced. Each test
 * checks what a user could see and what the application wrote to the console and to storage.
 *
 * jsdom only: the reload control is checked through a stubbed `window.location.reload`, and the
 * visual full-screen layout of the root fallback (`min-h-screen`) is a class check, not a render.
 * A real browser reload and the page rendering belong to Playwright (Task 33).
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRootErrorHandlers } from '@/app/root-error-handlers';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { PersistedData } from '@/domain/models/data-set';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { logError } from '@/services/log-error';
import {
  createManualTimers,
  dispatchLifecycleEvents,
  rawSnapshotOf,
} from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';

const ERROR_SENTINEL = 'SENTINEL-ERR-29-2-c47e';
const DATA_SENTINEL = 'SENTINEL-APPLIANCE-29-2-9d1b';

/** What the replaced modules do on their next render. */
const failure: { page: boolean; shell: boolean; value: unknown } = {
  page: false,
  shell: false,
  value: undefined,
};

vi.mock('@/pages/appliances-page', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/pages/appliances-page')>();
  return {
    ...actual,
    AppliancesPage: () => {
      if (failure.page) throw failure.value;
      return actual.AppliancesPage();
    },
  };
});

vi.mock('@/components/layout/app-header', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/layout/app-header')>();
  return {
    ...actual,
    AppHeader: (props: Parameters<typeof actual.AppHeader>[0]) => {
      if (failure.shell) throw failure.value;
      return actual.AppHeader(props);
    },
  };
});

const consoleSpies = guardConsole();

beforeEach(() => {
  failure.page = false;
  failure.shell = false;
  failure.value = new Error(`${ERROR_SENTINEL} at Object.<anonymous> (/src/app.tsx:10:5)`);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const DATA: PersistedData = {
  ...DEMO_DATA,
  isDemoData: false,
  appliances: [
    { ...DEMO_DATA.appliances[0]!, name: `AC ${DATA_SENTINEL}` },
    ...DEMO_DATA.appliances.slice(1),
  ],
};
const RAW = rawSnapshotOf(DATA);

function storedStorage() {
  return createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: RAW });
}

function primaryNav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Primary' });
}

/** The page or root fallback must carry no message, stack, path or stored field value. */
function expectNoLeak(): void {
  const text = document.body.textContent;
  expect(text).not.toContain(ERROR_SENTINEL);
  expect(text).not.toContain(DATA_SENTINEL);
  expect(text).not.toMatch(/\bat\s+\S+\s*\(/);
  expect(text).not.toMatch(/\.(tsx?|jsx?):\d+/);
  expect(text).not.toMatch(/node_modules|\/src\/|\\src\\/);
}

/** Console lines of every method, as one string. */
function consoleText(): string {
  return Object.values(consoleSpies)
    .flatMap((spy) => spy.mock.calls.map((args) => JSON.stringify(args)))
    .join('\n');
}

/** Removes the lines the test just asserted, so the console guard sees nothing else. */
function clearConsole(): void {
  for (const spy of Object.values(consoleSpies)) spy.mockClear();
}

/** Stubs `reload` only for the click, so the hash router keeps the real location. */
async function clickReload(user: ReturnType<typeof userEvent.setup>): Promise<number> {
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  try {
    await user.click(screen.getByRole('button', { name: 'Reload PlugWise' }));
  } finally {
    vi.unstubAllGlobals();
  }
  return reload.mock.calls.length;
}

describe('a page that throws is isolated (28.1)', () => {
  it('replaces only the page content: shell, header, notifications and navigation stay', () => {
    failure.page = true;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    const main = screen.getByRole('main');
    expect(within(main).getByRole('alert')).toHaveTextContent(
      'An unexpected error occurred on this page.'
    );
    expect(within(main).getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(within(main).getByRole('heading', { level: 1 })).toHaveTextContent(
      'Something went wrong on this page.'
    );
    expect(within(main).getByRole('button', { name: 'Reload PlugWise' })).toBeVisible();
    // The page itself is gone; the shell is not.
    expect(screen.queryByRole('region', { name: 'Appliance list' })).toBeNull();
    expect(screen.getByText('PlugWise')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
    expect(primaryNav()).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Primary (compact)' })).toBeInTheDocument();
    expect(within(primaryNav()).getByRole('link', { name: 'Appliances' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    // Not the full-screen root fallback.
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(main).not.toHaveClass('min-h-screen');
    expectNoLeak();
    clearConsole();
  });

  it('keeps all five links in order and operable by pointer', async () => {
    const user = userEvent.setup();
    failure.page = true;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    clearConsole();
    const links = within(primaryNav()).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Dashboard',
      'Appliances',
      'Simulator',
      'Scenarios',
      'Settings',
    ]);
    for (const [name, hash] of [
      ['Scenarios', '#/scenarios'],
      ['Settings', '#/settings'],
      ['Simulator', '#/simulator'],
      ['Dashboard', '#/dashboard'],
    ] as const) {
      await user.click(within(primaryNav()).getByRole('link', { name }));
      expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
      expect(window.location.hash).toBe(hash);
    }
  });

  it('keeps the links reachable and operable by keyboard from the fallback', async () => {
    const user = userEvent.setup();
    failure.page = true;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    clearConsole();
    const nav = primaryNav();
    // Skip link first, then the five links of the primary navigation in order.
    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveFocus();
    for (const name of ['Dashboard', 'Appliances', 'Simulator', 'Scenarios', 'Settings']) {
      await user.tab();
      expect(within(nav).getByRole('link', { name })).toHaveFocus();
    }
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    expect(screen.queryByText('An unexpected error occurred on this page.')).toBeNull();
  });

  it('offers a reload control that calls window.location.reload once', async () => {
    const user = userEvent.setup();
    failure.page = true;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    clearConsole();
    expect(await clickReload(user)).toBe(1);
  });
});

describe('console output of an error (28.3)', () => {
  it('writes exactly one fixed [PlugWise] line and no message, stack or stored value', () => {
    failure.page = true;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    expect(consoleSpies.error.mock.calls).toEqual([['[PlugWise]', 'PageErrorBoundary', 'Error']]);
    for (const method of ['warn', 'log', 'info', 'debug'] as const) {
      expect(consoleSpies[method].mock.calls).toEqual([]);
    }
    expect(consoleText()).not.toContain(ERROR_SENTINEL);
    expect(consoleText()).not.toContain(DATA_SENTINEL);
    clearConsole();
  });

  it('logs only the type name of a thrown non-Error value', () => {
    failure.page = true;
    failure.value = `${ERROR_SENTINEL} ${DATA_SENTINEL}`;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    expect(consoleSpies.error.mock.calls).toEqual([['[PlugWise]', 'PageErrorBoundary', 'string']]);
    expect(consoleText()).not.toContain(ERROR_SENTINEL);
    expectNoLeak();
    clearConsole();
  });

  it('logs only the error name of a custom Error type', () => {
    failure.page = true;
    failure.value = new RangeError(ERROR_SENTINEL);
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    expect(consoleSpies.error.mock.calls).toEqual([
      ['[PlugWise]', 'PageErrorBoundary', 'RangeError'],
    ]);
    clearConsole();
  });
});

describe('stored data is untouched by an error (28.2, 20.3)', () => {
  it('writes nothing, replaces nothing and restores the same data after a reload', async () => {
    const user = userEvent.setup();
    const manual = createManualTimers();
    const storage = storedStorage();
    failure.page = true;
    const first = renderApp({ storage, hash: '#/appliances', timers: manual.timers });
    clearConsole();
    expect(within(screen.getByRole('main')).getByRole('alert')).toBeInTheDocument();

    // Lifecycle events and navigation must not write either.
    dispatchLifecycleEvents();
    await user.click(within(primaryNav()).getByRole('link', { name: 'Dashboard' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    dispatchLifecycleEvents();
    manual.runAll();

    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(manual.pendingCount).toBe(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(RAW);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(storage.inner.keys()).toEqual([SNAPSHOT_STORAGE_KEY]);

    // "Reload": a new application on the same storage shows the same data, not Demo_Data.
    first.unmount();
    failure.page = false;
    renderApp({ storage, hash: '#/appliances' });
    expect(screen.getByText(`AC ${DATA_SENTINEL}`)).toBeVisible();
    expect(screen.getAllByRole('row')).toHaveLength(DATA.appliances.length + 1);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(RAW);
  });
});

describe('recovery by navigation (28.4)', () => {
  it('shows the page again after the route changes and the error is gone', async () => {
    const user = userEvent.setup();
    failure.page = true;
    renderApp({ storage: storedStorage(), hash: '#/appliances' });
    clearConsole();
    expect(screen.getByText('An unexpected error occurred on this page.')).toBeVisible();

    await user.click(within(primaryNav()).getByRole('link', { name: 'Scenarios' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Scenarios' })).toBeVisible();
    expect(screen.queryByText('An unexpected error occurred on this page.')).toBeNull();

    // Back on the failing page while it still fails: the fallback returns, the shell is intact.
    await user.click(within(primaryNav()).getByRole('link', { name: 'Appliances' }));
    expect(screen.getByText('An unexpected error occurred on this page.')).toBeVisible();
    clearConsole();

    failure.page = false;
    await user.click(within(primaryNav()).getByRole('link', { name: 'Dashboard' }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    await user.click(within(primaryNav()).getByRole('link', { name: 'Appliances' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
    expect(screen.getByText(`AC ${DATA_SENTINEL}`)).toBeVisible();
    expect(screen.queryByText('An unexpected error occurred on this page.')).toBeNull();
  });
});

describe('an error outside any page shows the root fallback (28.5, 28.6)', () => {
  it('replaces the whole application with a full-screen fallback and a reload control', async () => {
    const user = userEvent.setup();
    failure.shell = true;
    const storage = storedStorage();
    renderApp({ storage, hash: '#/dashboard' });
    expect(screen.queryByRole('navigation')).toBeNull();
    const main = screen.getByRole('main');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(main).toHaveClass('min-h-screen');
    expect(within(main).getByRole('heading', { level: 1 })).toHaveTextContent(
      'Something went wrong'
    );
    expect(within(main).getByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    expect(within(main).getByRole('button', { name: 'Reload PlugWise' })).toBeVisible();
    expectNoLeak();

    expect(consoleSpies.error.mock.calls).toEqual([['[PlugWise]', 'RootErrorBoundary', 'Error']]);
    expect(consoleText()).not.toContain(ERROR_SENTINEL);
    clearConsole();

    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(RAW);
    expect(await clickReload(user)).toBe(1);
  });

  it('shows no stack trace for a thrown string either', () => {
    failure.shell = true;
    failure.value = `${ERROR_SENTINEL} at x (/src/main.tsx:1:1)`;
    renderApp({ storage: storedStorage(), hash: '#/dashboard' });
    expectNoLeak();
    expect(consoleSpies.error.mock.calls).toEqual([['[PlugWise]', 'RootErrorBoundary', 'string']]);
    clearConsole();
  });
});

describe('root error handlers on a real React root (28.3)', () => {
  it('an uncaught render error is logged as the fixed context and the error name only', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container, createRootErrorHandlers(logError));
    function Unprotected(): never {
      throw new Error(`${ERROR_SENTINEL} ${DATA_SENTINEL}`);
    }
    // Inside `act`, React rethrows the error to the test instead of calling the root handler, so
    // the render runs outside `act` and the scheduler delivers the error to `onUncaughtError`.
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      root.render(<Unprotected />);
      await vi.waitFor(() => {
        expect(
          consoleSpies.error.mock.calls.filter((args) => args[0] === '[PlugWise]')
        ).toHaveLength(1);
      });
      root.unmount();
    } finally {
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    const ours = consoleSpies.error.mock.calls.filter((args) => args[0] === '[PlugWise]');
    expect(ours).toEqual([['[PlugWise]', 'uncaughtError', 'Error']]);
    expect(consoleText()).not.toContain(ERROR_SENTINEL);
    expect(consoleText()).not.toContain(DATA_SENTINEL);
    container.remove();
    clearConsole();
  });

  it('a recoverable error is logged the same way, and a caught one is not logged twice', () => {
    const handlers = createRootErrorHandlers(logError);
    handlers.onRecoverableError(new TypeError(ERROR_SENTINEL), { componentStack: DATA_SENTINEL });
    handlers.onCaughtError(new Error(ERROR_SENTINEL), { componentStack: DATA_SENTINEL });
    expect(consoleSpies.error.mock.calls).toEqual([
      ['[PlugWise]', 'recoverableError', 'TypeError'],
    ]);
    expect(consoleText()).not.toContain(ERROR_SENTINEL);
    expect(consoleText()).not.toContain(DATA_SENTINEL);
    clearConsole();
  });
});
