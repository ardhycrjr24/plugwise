/**
 * Task 22.1: the 21.4 unreadable-data banner of the app shell. The shell receives boot notices as a
 * prop (Task 22.3 wires `bootstrap()`); these tests drive that prop directly.
 */
import { StrictMode, useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PERSISTENCE_WARNING_MESSAGE,
  UNREADABLE_DATA_BACKED_UP_MESSAGE,
  type ShellNotice,
} from '@/app/hooks';
import { announcementForExternalLoad } from '@/app/hooks/use-persistence-announcements';
import { createLateBoundPersistenceHost } from '@/app/persistence-host';
import { AppShell } from '@/components/layout/app-shell';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { createPersistenceController, systemTimers } from '@/services/persistence-controller';
import { createSpyStorage } from '../support/memory-storage';
import { renderWithProviders } from '../support/render-with-providers';

const NOW = '2025-03-04T05:06:07.000Z';
const EXACT_TEXT = 'Some saved data could not be read. A backup copy was kept in this browser.';

interface SetupOptions {
  readonly notices?: readonly ShellNotice[];
  readonly strict?: boolean;
  /** Parent owns the state (default) or the shell keeps it (`false`). */
  readonly hasCallback?: boolean;
  readonly locked?: boolean;
}

function Harness({
  initial,
  hasCallback,
  onDismiss,
}: {
  initial: readonly ShellNotice[];
  hasCallback: boolean;
  onDismiss: (notice: ShellNotice) => void;
}) {
  const [notices, setNotices] = useState(initial);
  const [, setRenderCount] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setRenderCount((count) => count + 1)}>
        Rerender
      </button>
      <button type="button" onClick={() => setNotices(initial)}>
        Show notice again
      </button>
      <AppShell
        onExport={vi.fn()}
        notices={notices}
        onDismissNotice={
          hasCallback
            ? (notice) => {
                onDismiss(notice);
                setNotices((current) => current.filter((item) => item !== notice));
              }
            : undefined
        }
      >
        <h1>Page</h1>
      </AppShell>
    </>
  );
}

function setup(options: SetupOptions = {}) {
  const storage = createSpyStorage();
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
  const onDismiss = vi.fn();
  const ui = (
    <Harness
      initial={options.notices ?? ['unreadableDataBackedUp']}
      hasCallback={options.hasCallback ?? true}
      onDismiss={onDismiss}
    />
  );
  const view = renderWithProviders(options.strict === true ? <StrictMode>{ui}</StrictMode> : ui, {
    withAppRoot: false,
    persistence: options.locked === true ? 'sessionLocked' : 'normal',
    persistenceStore: options.locked === true ? null : controller,
    storage,
  });
  return { ...view, controller, storage, onDismiss };
}

const notifications = (): HTMLElement => screen.getByRole('region', { name: 'Notifications' });
const regionTexts = (testId: string): string[] =>
  within(screen.getByTestId(testId))
    .queryAllByText(/.+/)
    .map((node) => node.textContent ?? '');
const politeTexts = (): string[] => regionTexts('live-polite');
const assertiveTexts = (): string[] => regionTexts('live-assertive');

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('21.4 unreadable-data banner', () => {
  it('shows the exact owner-approved text with a labelled dismiss button', () => {
    setup();
    expect(UNREADABLE_DATA_BACKED_UP_MESSAGE).toBe(EXACT_TEXT);
    const region = notifications();
    expect(within(region).getByText(EXACT_TEXT)).toBeInTheDocument();
    const button = within(region).getByRole('button', { name: 'Dismiss notice' });
    expect(button).toHaveAccessibleName('Dismiss notice');
  });

  it.each([['{Enter}'], [' ']])(
    'dismisses with the keyboard (%j) and calls the callback',
    async (key) => {
      const user = userEvent.setup();
      const { onDismiss } = setup();
      await user.tab(); // skip link
      const button = within(notifications()).getByRole('button', { name: 'Dismiss notice' });
      button.focus();
      await user.keyboard(key);
      expect(within(notifications()).queryByText(EXACT_TEXT)).toBeNull();
      expect(onDismiss).toHaveBeenCalledExactlyOnceWith('unreadableDataBackedUp');
    }
  );

  it('keeps its own dismissed state when no callback is given', () => {
    setup({ hasCallback: false });
    fireEvent.click(within(notifications()).getByRole('button', { name: 'Dismiss notice' }));
    expect(within(notifications()).queryByText(EXACT_TEXT)).toBeNull();
  });

  it('makes no storage call when dismissed', () => {
    const { storage } = setup();
    const counts = () =>
      (['getItem', 'setItem', 'removeItem'] as const).map(
        (method) => storage.callsOf(method).length
      );
    const before = counts();
    fireEvent.click(within(notifications()).getByRole('button', { name: 'Dismiss notice' }));
    expect(counts()).toEqual(before);
  });

  it.each([[['storageUnavailable' as const]], [[]]])(
    'shows no banner for notices %j',
    (notices) => {
      setup({ notices });
      expect(screen.queryByText(EXACT_TEXT)).toBeNull();
      expect(within(notifications()).queryAllByRole('button')).toHaveLength(0);
    }
  );

  it.each([[true], [false]])(
    'announces it exactly once, assertively and never politely (StrictMode: %s)',
    async (strict) => {
      setup({ strict });
      expect(within(notifications()).getAllByText(EXACT_TEXT)).toHaveLength(1);
      await waitFor(() => {
        expect(assertiveTexts()).toEqual([EXACT_TEXT]);
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(assertiveTexts()).toEqual([EXACT_TEXT]);
      expect(politeTexts()).toEqual([]);
    }
  );

  it.each([[true], [false]])(
    'announces once per occurrence across re-render, navigation, dismiss and reappearance (StrictMode: %s)',
    async (strict) => {
      setup({ strict });
      await waitFor(() => {
        expect(assertiveTexts()).toEqual([EXACT_TEXT]);
      });
      // Re-render and navigation keep the same banner instance.
      fireEvent.click(screen.getByRole('button', { name: 'Rerender' }));
      act(() => {
        window.location.hash = '#/settings';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(assertiveTexts()).toEqual([EXACT_TEXT]);
      // Dismissing announces nothing more.
      fireEvent.click(within(notifications()).getByRole('button', { name: 'Dismiss notice' }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(assertiveTexts()).toEqual([EXACT_TEXT]);
      // A new occurrence announces again.
      fireEvent.click(screen.getByRole('button', { name: 'Show notice again' }));
      await waitFor(() => {
        expect(assertiveTexts()).toEqual([EXACT_TEXT, EXACT_TEXT]);
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(assertiveTexts()).toEqual([EXACT_TEXT, EXACT_TEXT]);
      expect(politeTexts()).toEqual([]);
    }
  );

  it('keeps the backup key and makes no storage call when dismissed', () => {
    const { storage } = setup();
    storage.setItem(SNAPSHOT_BACKUP_STORAGE_KEY, 'raw-backup');
    const calls = () => [
      storage.callsOf('getItem').length,
      storage.callsOf('setItem').length,
      storage.callsOf('removeItem').length,
    ];
    const before = calls();
    fireEvent.click(within(notifications()).getByRole('button', { name: 'Dismiss notice' }));
    expect(calls()).toEqual(before);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('raw-backup');
  });

  it('is not announced by the persistence announcements', () => {
    expect(announcementForExternalLoad('unreadableDataBackedUp')).toBeNull();
  });

  it('is a separate element from the 20.5 warning and both can show at once', () => {
    setup({ locked: true });
    const region = notifications();
    const unreadable = within(region).getByText(EXACT_TEXT);
    const warning = within(region).getByText(PERSISTENCE_WARNING_MESSAGE);
    expect(unreadable).not.toBe(warning);
    expect(unreadable.closest('[data-tone]')).not.toBe(warning.closest('[data-tone]'));
    // Only the 21.4 banner has a dismiss control.
    expect(within(region).getAllByRole('button', { name: /dismiss/i })).toHaveLength(1);
    act(() => {
      fireEvent.click(within(region).getByRole('button', { name: 'Dismiss notice' }));
    });
    expect(within(region).queryByText(EXACT_TEXT)).toBeNull();
    expect(within(region).getByText(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();
  });
});
