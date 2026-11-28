/**
 * Component-level tests for the Recovery_Screen (Task 22.4; D-22, D-26). The bootstrap →
 * RecoveryScreen → startLockedSession flow is covered by Task 22.6.
 */
import { StrictMode, type ReactElement } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecoveryScreen } from '@/components/layout/recovery-screen';
import { LiveAnnouncer } from '@/components/shared/live-announcer';
import { createPersistenceController } from '@/services/persistence-controller';

vi.mock('@/services/persistence-controller', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/services/persistence-controller')>();
  return { ...original, createPersistenceController: vi.fn(original.createPersistenceController) };
});

const TITLE = 'Saved data could not be read — PlugWise';

function renderScreen(onLoadDemoData = vi.fn(), options: { strict?: boolean } = {}) {
  const tree: ReactElement = (
    <LiveAnnouncer>
      <RecoveryScreen onLoadDemoData={onLoadDemoData} />
    </LiveAnnouncer>
  );
  render(options.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
  return onLoadDemoData;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('RecoveryScreen', () => {
  it('has one main landmark, one h1, the document title and no navigation', () => {
    renderScreen();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const headings = screen.getAllByRole('heading');
    expect(headings).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Saved data could not be read'
    );
    expect(document.title).toBe(TITLE);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
  });

  it('states what happened and that Demo Data is not saved', () => {
    renderScreen();
    const main = screen.getByRole('main');
    expect(main.textContent).toContain('could not be read and could not be backed up');
    expect(main.textContent).toContain('left in place');
    expect(main.textContent).toContain('exists in memory only and will not be saved');
  });

  it('moves focus to the heading', () => {
    renderScreen();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('offers only "Load Demo Data", with no export or replace text', () => {
    renderScreen();
    const main = screen.getByRole('main');
    const interactive = main.querySelectorAll('a, button, input, select, textarea, [tabindex="0"]');
    expect(interactive).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Load Demo Data' })).toBeTruthy();
    for (const element of main.querySelectorAll('*')) {
      const label = `${element.textContent} ${element.getAttribute('aria-label') ?? ''}`;
      expect(label.toLowerCase()).not.toContain('export');
    }
    expect(main.textContent?.toLowerCase()).not.toContain('replace');
  });

  it('calls onLoadDemoData once on click', async () => {
    const onLoad = renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Load Demo Data' }));
    expect(onLoad).toHaveBeenCalledTimes(1);
  });

  it.each(['{Enter}', ' '])('calls onLoadDemoData once on keyboard %j', async (key) => {
    const onLoad = renderScreen();
    screen.getByRole('button', { name: 'Load Demo Data' }).focus();
    await userEvent.keyboard(key);
    expect(onLoad).toHaveBeenCalledTimes(1);
  });

  it('ignores a second activation', async () => {
    const onLoad = renderScreen();
    const button = screen.getByRole('button', { name: 'Load Demo Data' });
    await userEvent.dblClick(button);
    expect(onLoad).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'announces the explanation once, assertively (strict: %s)',
    async (strict) => {
      renderScreen(vi.fn(), { strict });
      const assertive = screen.getByTestId('live-assertive');
      await waitFor(() => {
        expect(within(assertive).getAllByText(/could not be backed up/)).toHaveLength(1);
      });
      expect(within(screen.getByTestId('live-polite')).queryAllByText(/./)).toHaveLength(0);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(within(assertive).getAllByText(/could not be backed up/)).toHaveLength(1);
    }
  );

  it('renders without a LiveAnnouncer', () => {
    render(<RecoveryScreen onLoadDemoData={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('touches no storage, creates no controller, leaves the hash and the console alone', async () => {
    const storageCalls = [
      vi.spyOn(Storage.prototype, 'getItem'),
      vi.spyOn(Storage.prototype, 'setItem'),
      vi.spyOn(Storage.prototype, 'removeItem'),
    ];
    const consoleSpies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
    ];
    const addListener = vi.spyOn(window, 'addEventListener');
    window.location.hash = '#/settings';
    const listenersBefore = addListener.mock.calls.length;
    renderScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Load Demo Data' }));
    for (const spy of storageCalls) expect(spy).not.toHaveBeenCalled();
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
    expect(vi.mocked(createPersistenceController)).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#/settings');
    const registered = addListener.mock.calls
      .slice(listenersBefore)
      .map(([type]) => type)
      .filter((type) =>
        ['storage', 'pagehide', 'visibilitychange', 'pageshow', 'hashchange'].includes(type)
      );
    expect(registered).toEqual([]);
    window.location.hash = '';
  });

  it('renders without AppShell or #app-root, and inside an #app-root element', () => {
    const first = render(
      <LiveAnnouncer>
        <RecoveryScreen onLoadDemoData={vi.fn()} />
      </LiveAnnouncer>
    );
    expect(document.getElementById('app-root')).toBeNull();
    expect(document.getElementById('modal-root')).toBeNull();
    first.unmount();
    render(
      <LiveAnnouncer>
        <div id="app-root">
          <RecoveryScreen onLoadDemoData={vi.fn()} />
        </div>
      </LiveAnnouncer>
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Load Demo Data' })).toBeTruthy();
  });
});
