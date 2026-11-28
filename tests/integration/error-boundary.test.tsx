/**
 * Task 21.4: RootErrorBoundary and PageErrorBoundary (28.1–28.6).
 *
 * About the console sentinel test (28.3). React itself writes every caught render error to
 * `console.error` (the thrown error object, which includes its message and stack), and jsdom may
 * add its own report. That output is produced by the framework, not by PlugWise code, and these
 * tests cannot and do not stop it. What they prove is narrower and checkable:
 *  - the boundaries hand `onError` exactly two arguments (a fixed context label and the caught
 *    value), never the React component stack;
 *  - the real `logError` called with them writes exactly one console line, whose parts are
 *    `'[PlugWise]'`, the fixed context and the error name, so no message, stack or user data;
 *  - nothing is written to `console.warn/log/info/debug`;
 *  - no sentinel reaches the DOM fallback.
 * Calls to `console.error` whose first argument is not `'[PlugWise]'` are classified as framework
 * output and are excluded from the sentinel check on purpose.
 */
import { useState } from 'react';
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppliances } from '@/app/hooks';
import { PageErrorBoundary, RootErrorBoundary } from '@/components/shared/error-boundary';
import { PageHeading } from '@/components/shared/page-heading';
import { logError } from '@/services/log-error';
import { renderWithProviders } from '../support/render-with-providers';

const ERROR_SENTINEL = 'SENTINEL-ERR-7f3a9c';
const DATA_SENTINEL = 'SENTINEL-APPLIANCE-NAME-b41d';
const PREFIX = '[PlugWise]';
const CONSOLE_METHODS = ['error', 'warn', 'log', 'info', 'debug'] as const;
type ConsoleMethod = (typeof CONSOLE_METHODS)[number];

const PAGES = ['dashboard', 'appliances', 'simulator', 'scenarios', 'settings'] as const;
type PageName = (typeof PAGES)[number];
const PAGE_LABELS: Record<PageName, string> = {
  dashboard: 'Dashboard',
  appliances: 'Appliances',
  simulator: 'Simulator',
  scenarios: 'Scenarios',
  settings: 'Settings',
};

/** Per-test switch so a page can fail first and succeed later. */
const failure: { isActive: boolean; value: unknown } = {
  isActive: true,
  value: new Error(ERROR_SENTINEL),
};

function Bomb() {
  if (failure.isActive) {
    // Tests also throw non-Error values, which a boundary must survive.
    throw failure.value;
  }
  return <p>Recovered content</p>;
}

function stringifyArg(arg: unknown): string {
  if (arg instanceof Error) {
    return `${arg.name}: ${arg.message}\n${arg.stack ?? ''}`;
  }
  return typeof arg === 'string' ? arg : (JSON.stringify(arg) ?? String(arg));
}

type ConsoleCalls = Record<ConsoleMethod, unknown[][]>;

function captureConsole(): ConsoleCalls {
  const calls: ConsoleCalls = { error: [], warn: [], log: [], info: [], debug: [] };
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      calls[method].push(args);
    });
  }
  return calls;
}

function textOf(calls: readonly unknown[][]): string {
  return calls.map((args) => args.map(stringifyArg).join(' ')).join('\n');
}

beforeEach(() => {
  failure.isActive = true;
  failure.value = new Error(ERROR_SENTINEL);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** No LiveAnnouncer: its assertive region has role "alert", which these tests query for. */
function renderShell(ui: ReactElement) {
  return renderWithProviders(ui, { withAnnouncer: false });
}

function stubReload() {
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });
  return reload;
}

function navigationLinks(): HTMLElement[] {
  return screen.getAllByRole('link');
}

/** The error text must never appear as a stack trace: no "at x (file:line)" and no source paths. */
function expectNoStackTrace(container: HTMLElement): void {
  const text = container.textContent;
  expect(text).not.toMatch(/\bat\s+\S+\s*\(/);
  expect(text).not.toMatch(/\.(tsx?|jsx?):\d+/);
  expect(text).not.toMatch(/node_modules|\/src\/|\\src\\/);
  expect(text).not.toContain(ERROR_SENTINEL);
}

describe('RootErrorBoundary (28.5, 28.6)', () => {
  it('renders its children when nothing fails', () => {
    render(
      <RootErrorBoundary onError={vi.fn()}>
        <p>All good</p>
      </RootErrorBoundary>
    );
    expect(screen.getByText('All good')).toBeInTheDocument();
  });

  it('replaces everything, including the navigation, with a full-screen fallback', () => {
    captureConsole();
    const onError = vi.fn();
    const { container } = render(
      <RootErrorBoundary onError={onError}>
        <nav aria-label="Primary">
          <a href="#/dashboard">Dashboard</a>
        </nav>
        <Bomb />
      </RootErrorBoundary>
    );
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(main).toHaveClass('min-h-screen');
    expect(screen.getByRole('alert')).toHaveTextContent('An unexpected error occurred.');
    expect(screen.getByRole('button', { name: 'Reload PlugWise' })).toBeInTheDocument();
    expectNoStackTrace(container);
  });

  it('has exactly one h1 that is programmatically focusable (tabindex -1)', () => {
    captureConsole();
    render(
      <RootErrorBoundary onError={vi.fn()}>
        <Bomb />
      </RootErrorBoundary>
    );
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Something went wrong');
    expect(headings[0]).toHaveAttribute('tabindex', '-1');
    headings[0]?.focus();
    expect(headings[0]).toHaveFocus();
  });

  it('reloads through window.location.reload', async () => {
    captureConsole();
    const reload = stubReload();
    render(
      <RootErrorBoundary onError={vi.fn()}>
        <Bomb />
      </RootErrorBoundary>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reload PlugWise' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('passes a fixed context and the caught error, and nothing else, to onError', () => {
    captureConsole();
    const onError = vi.fn();
    render(
      <RootErrorBoundary onError={onError}>
        <Bomb />
      </RootErrorBoundary>
    );
    expect(onError).toHaveBeenCalledTimes(1);
    const args: unknown[] = onError.mock.calls[0] ?? [];
    expect(args).toHaveLength(2);
    expect(args[0]).toBe('RootErrorBoundary');
    expect(args[1]).toBe(failure.value);
  });
});

interface ShellProps {
  initialRoute?: PageName;
  onError: (context: string, error: unknown) => void;
  /** Rendered outside the boundary, inside the shell. */
  footer?: ReactNode;
  /** Rendered inside the page together with the failing child. */
  pageText?: string;
}

/** Navigation + `PageErrorBoundary` around the page outlet, like the application shell. */
function Shell({ initialRoute = 'appliances', onError, footer, pageText }: ShellProps) {
  const [route, setRoute] = useState<PageName>(initialRoute);
  const appliances = useAppliances();
  const go = (page: PageName) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    setRoute(page);
  };
  return (
    <>
      <nav aria-label="Primary">
        <ul>
          {PAGES.map((page) => (
            <li key={page}>
              <a
                href={`#/${page}`}
                aria-current={page === route ? 'page' : undefined}
                onClick={go(page)}
              >
                {PAGE_LABELS[page]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <p data-testid="appliance-count">{appliances.length}</p>
      <main id="main-content">
        <PageErrorBoundary resetKey={route} onError={onError}>
          {route === 'appliances' ? (
            <>
              {pageText !== undefined && <p>{pageText}</p>}
              <Bomb />
            </>
          ) : (
            <PageHeading title={PAGE_LABELS[route]} />
          )}
        </PageErrorBoundary>
      </main>
      {footer}
    </>
  );
}

describe('PageErrorBoundary (28.1, 28.4, 28.6)', () => {
  it('replaces only the page content and keeps the shell around it', () => {
    captureConsole();
    const { container } = renderShell(
      <Shell onError={vi.fn()} footer={<footer>Footer stays</footer>} pageText="Page body" />
    );
    expect(screen.queryByText('Page body')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'An unexpected error occurred on this page.'
    );
    expect(screen.getByRole('button', { name: 'Reload PlugWise' })).toBeInTheDocument();
    expect(screen.getByText('Footer stays')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('alert'));
    expectNoStackTrace(container);
  });

  it('has exactly one focusable h1 in the page fallback', () => {
    captureConsole();
    renderShell(<Shell onError={vi.fn()} />);
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Something went wrong on this page.');
    expect(headings[0]).toHaveAttribute('tabindex', '-1');
  });

  it('keeps all five navigation links in order, operable by pointer', async () => {
    captureConsole();
    const user = userEvent.setup();
    renderShell(<Shell onError={vi.fn()} />);
    const links = navigationLinks();
    expect(links.map((link) => link.textContent)).toEqual([
      'Dashboard',
      'Appliances',
      'Simulator',
      'Scenarios',
      'Settings',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      PAGES.map((page) => `#/${page}`)
    );
    await user.click(screen.getByRole('link', { name: 'Scenarios' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Scenarios' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the navigation reachable and operable by keyboard from the fallback', async () => {
    captureConsole();
    const user = userEvent.setup();
    renderShell(<Shell onError={vi.fn()} />);
    await user.tab();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveFocus();
    for (const name of ['Appliances', 'Simulator', 'Scenarios', 'Settings']) {
      await user.tab();
      expect(screen.getByRole('link', { name })).toHaveFocus();
    }
    await user.tab();
    expect(screen.getByRole('button', { name: 'Reload PlugWise' })).toHaveFocus();
    await user.tab({ shift: true });
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('recovers when resetKey changes, keeps in-memory data and renders the target page (28.4)', async () => {
    captureConsole();
    const user = userEvent.setup();
    renderShell(<Shell onError={vi.fn()} />);
    const countBefore = screen.getByTestId('appliance-count').textContent;
    expect(screen.getByRole('alert')).toBeInTheDocument();
    failure.isActive = false;
    // Same route, same key: the fallback stays even though the child would now render.
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Simulator' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Simulator' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Appliances' }));
    expect(screen.getByText('Recovered content')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('appliance-count').textContent).toBe(countBefore);
  });

  it('keeps the fallback when the boundary re-renders with the same resetKey', () => {
    captureConsole();
    const { rerender } = render(
      <PageErrorBoundary resetKey="a" onError={vi.fn()}>
        <Bomb />
      </PageErrorBoundary>
    );
    failure.isActive = false;
    rerender(
      <PageErrorBoundary resetKey="a" onError={vi.fn()}>
        <Bomb />
      </PageErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <PageErrorBoundary resetKey="b" onError={vi.fn()}>
        <Bomb />
      </PageErrorBoundary>
    );
    expect(screen.getByText('Recovered content')).toBeInTheDocument();
  });

  it('reloads through window.location.reload', async () => {
    captureConsole();
    const reload = stubReload();
    renderShell(<Shell onError={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reload PlugWise' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('passes a fixed context and the caught error, and nothing else, to onError', () => {
    captureConsole();
    const onError = vi.fn();
    renderShell(<Shell onError={onError} />);
    expect(onError).toHaveBeenCalledTimes(1);
    const args: unknown[] = onError.mock.calls[0] ?? [];
    expect(args).toHaveLength(2);
    expect(args[0]).toBe('PageErrorBoundary');
    expect(args[1]).toBe(failure.value);
  });
});

describe('console sentinel test (28.3)', () => {
  it('writes only [PlugWise], the fixed context and the error name through the real logError', () => {
    const calls = captureConsole();
    renderShell(<Shell onError={logError} pageText={DATA_SENTINEL} />);

    const ours = calls.error.filter((args) => args[0] === PREFIX);
    expect(ours).toEqual([[PREFIX, 'PageErrorBoundary', 'Error']]);
    expect(textOf(ours)).not.toContain(ERROR_SENTINEL);
    expect(textOf(ours)).not.toContain(DATA_SENTINEL);
    for (const method of ['warn', 'log', 'info', 'debug'] as const) {
      expect(calls[method]).toEqual([]);
    }
  });

  it('keeps user data and the error message out of the DOM and out of our log line', () => {
    const calls = captureConsole();
    failure.value = new Error(`failed for ${DATA_SENTINEL}`);
    const { container } = renderShell(<Shell onError={logError} pageText={DATA_SENTINEL} />);
    expect(container.textContent).not.toContain(DATA_SENTINEL);
    const ours = calls.error.filter((args) => args[0] === PREFIX);
    expect(ours).toHaveLength(1);
    expect(textOf(ours)).not.toContain(DATA_SENTINEL);
    for (const method of ['warn', 'log', 'info', 'debug'] as const) {
      expect(textOf(calls[method])).not.toContain(DATA_SENTINEL);
    }
  });

  it('logs only the type name for a thrown non-Error value', () => {
    const calls = captureConsole();
    failure.value = ERROR_SENTINEL;
    const { container } = render(
      <RootErrorBoundary onError={logError}>
        <Bomb />
      </RootErrorBoundary>
    );
    const ours = calls.error.filter((args) => args[0] === PREFIX);
    expect(ours).toEqual([[PREFIX, 'RootErrorBoundary', 'string']]);
    expect(container.textContent).not.toContain(ERROR_SENTINEL);
  });

  it('logs only the error name for a custom error type', () => {
    const calls = captureConsole();
    failure.value = new TypeError(ERROR_SENTINEL);
    render(
      <RootErrorBoundary onError={logError}>
        <Bomb />
      </RootErrorBoundary>
    );
    const ours = calls.error.filter((args) => args[0] === PREFIX);
    expect(ours).toEqual([[PREFIX, 'RootErrorBoundary', 'TypeError']]);
  });
});

describe('storage is untouched by an error (28.2)', () => {
  it('does not write, remove or clear any localStorage entry or injected storage', () => {
    captureConsole();
    const stored = JSON.stringify({ version: 1, note: DATA_SENTINEL });
    localStorage.setItem('plugwise.snapshot', stored);
    const entriesBefore = Object.entries(localStorage);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
    const clear = vi.spyOn(Storage.prototype, 'clear');

    const { storage } = renderShell(<Shell onError={logError} pageText={DATA_SENTINEL} />);
    expect(screen.getByRole('alert')).toBeInTheDocument();

    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(Object.entries(localStorage)).toEqual(entriesBefore);
    expect(localStorage.getItem('plugwise.snapshot')).toBe(stored);
    expect(storage.calls).toEqual([]);
    localStorage.clear();
  });

  it('leaves the stored value unchanged when the root boundary fails too', () => {
    captureConsole();
    localStorage.setItem('plugwise.snapshot', 'raw-value');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(
      <RootErrorBoundary onError={logError}>
        <Bomb />
      </RootErrorBoundary>
    );
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.getItem('plugwise.snapshot')).toBe('raw-value');
    localStorage.clear();
  });
});

describe('fallback text (28.6)', () => {
  it('shows no error message, stack or file path in the root fallback', () => {
    captureConsole();
    failure.value = new Error(`${ERROR_SENTINEL} at Object.<anonymous> (/src/app.tsx:10:5)`);
    const { container } = render(
      <RootErrorBoundary onError={vi.fn()}>
        <Bomb />
      </RootErrorBoundary>
    );
    expectNoStackTrace(container);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Something went wrong');
  });
});
