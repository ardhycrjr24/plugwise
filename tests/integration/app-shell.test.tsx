/**
 * App shell, navigation and global banners (Task 22.1; requirements 27.1, 27.2, 34.2, 34.6, 34.8,
 * 20.5, 20.8, 21.10, 21.11, 33.4, 33.10, D-26).
 *
 * Limits of jsdom: no stylesheet is loaded, so `hidden md:block` / `md:hidden` do not hide
 * anything here, both navs are present and focusable, and real breakpoint behavior (which nav is
 * visible, the fixed bar not covering content, `scroll-padding-bottom`) needs Playwright. jsdom
 * does not implement `inert`; the tests assert the attribute only. Not covered here: the 21.4
 * unreadable-data message (no exact text exists yet), the route outlet and `main.tsx` wiring.
 */
import { StrictMode, useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CROSS_TAB_CONFLICT_MESSAGE,
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  PERSISTENCE_WARNING_NO_EXPORT_MESSAGE,
} from '@/app/hooks';
import { createLateBoundPersistenceHost } from '@/app/persistence-host';
import { parseHash, useHashRoute } from '@/app/router';
import { AppShell } from '@/components/layout/app-shell';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { PageHeading } from '@/components/shared/page-heading';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot, canExport, serializeSnapshot } from '@/domain/serialization/snapshot';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  createPersistenceController,
  systemTimers,
  type PersistenceController,
} from '@/services/persistence-controller';
import { createThrowingStorage } from '../support/memory-storage';
import { renderWithProviders } from '../support/render-with-providers';

const NOW = '2025-03-04T05:06:07.000Z';
const LINKS = [
  ['Dashboard', '#/dashboard'],
  ['Appliances', '#/appliances'],
  ['Simulator', '#/simulator'],
  ['Scenarios', '#/scenarios'],
  ['Settings', '#/settings'],
] as const;

/** Stand-in for the route outlet of Task 22.3: one `h1` per route inside `main`. */
function Page() {
  const match = useHashRoute();
  const [isOpen, setIsOpen] = useState(false);
  const title = match.kind === 'page' ? match.route : 'not found';
  return (
    <>
      <PageHeading key={title} title={title} />
      <button
        type="button"
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Open dialog
      </button>
      {isOpen && (
        <ConfirmDialog
          title="Sample dialog"
          message="Sample"
          confirmLabel="OK"
          onConfirm={() => {
            setIsOpen(false);
          }}
          onCancel={() => {
            setIsOpen(false);
          }}
        />
      )}
    </>
  );
}

interface SetupOptions {
  readonly hash?: string;
  readonly locked?: boolean;
  readonly withController?: boolean;
  readonly strict?: boolean;
  /** Starting in-memory data; defaults to the demo data. */
  readonly data?: PersistedData;
}

function setup(options: SetupOptions = {}) {
  window.location.hash = options.hash ?? '#/dashboard';
  const storage = createThrowingStorage(null);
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
  const onExport = vi.fn();
  const shell = (
    <AppShell onExport={onExport}>
      <Page />
    </AppShell>
  );
  const view = renderWithProviders(
    options.strict === true ? <StrictMode>{shell}</StrictMode> : shell,
    {
      withAppRoot: false,
      data: options.data,
      persistence: options.locked === true ? 'sessionLocked' : 'normal',
      persistenceStore:
        options.withController === false || options.locked === true ? null : controller,
    }
  );
  return { ...view, controller, storage, onExport };
}

/** Fails the snapshot check, so `canExport` is false (22.5 canExport=false case). */
const INVALID_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: [{ ...DEMO_DATA.appliances[0]!, powerWatts: -1 }],
};
const assertiveTexts = (): string[] =>
  within(screen.getByTestId('live-assertive'))
    .queryAllByText(/.+/)
    .map((node) => node.textContent ?? '');

const notifications = (): HTMLElement => screen.getByRole('region', { name: 'Notifications' });

/** Makes every snapshot write fail, then performs one write: status becomes `failing` (20.5). */
function failWrite(
  controller: PersistenceController,
  storage: ReturnType<typeof createThrowingStorage>
) {
  storage.failOn = { methods: ['setItem'], keys: [SNAPSHOT_STORAGE_KEY] };
  act(() => {
    controller.schedule(DEMO_DATA);
    controller.flush();
  });
}

function succeedWrite(
  controller: PersistenceController,
  storage: ReturnType<typeof createThrowingStorage>
) {
  storage.failOn = null;
  act(() => {
    controller.schedule({ ...DEMO_DATA });
    controller.flush();
  });
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('structure (27.1, 33.10, design §8.1, §11.2)', () => {
  it('renders #app-root with skip link, header, nav, notifications and one main; #modal-root is a sibling', () => {
    const { container } = setup();
    const appRoot = container.querySelector('#app-root');
    const modalRoot = container.querySelector('#modal-root');
    expect(appRoot).not.toBeNull();
    expect(modalRoot).not.toBeNull();
    expect(appRoot).not.toContainElement(modalRoot as HTMLElement);
    expect(modalRoot?.parentElement).toBe(appRoot?.parentElement);
    expect(modalRoot).toBeEmptyDOMElement();

    const main = screen.getByRole('main');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    for (const element of [
      screen.getByRole('link', { name: 'Skip to main content' }),
      screen.getByRole('banner'),
      screen.getByRole('navigation', { name: 'Primary' }),
      notifications(),
      main,
    ]) {
      expect(appRoot).toContainElement(element);
    }
    expect(within(screen.getByRole('banner')).getByText('PlugWise')).toBeInTheDocument();
    expect(
      within(screen.getByRole('banner')).getByText('Understand your energy. Control your costs.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('has five real anchors in order in the primary nav and the compact nav, with distinct names', () => {
    setup();
    const primary = screen.getByRole('navigation', { name: 'Primary' });
    const compact = screen.getByRole('navigation', { name: 'Primary (compact)' });
    for (const nav of [primary, compact]) {
      const links = within(nav).getAllByRole('link');
      expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual(
        LINKS.map(([label, href]) => [label, href])
      );
      // Every href is a hash route the router understands.
      for (const link of links) {
        expect(parseHash(link.getAttribute('href') ?? '').kind).toBe('page');
      }
    }
  });

  it('declares the responsive switch with CSS class tokens only (real breakpoints need Playwright)', () => {
    setup();
    const primary = screen.getByRole('navigation', { name: 'Primary' });
    const compact = screen.getByRole('navigation', { name: 'Primary (compact)' });
    expect(primary).toHaveClass('hidden', 'md:block');
    expect(compact).toHaveClass('fixed', 'bottom-0', 'md:hidden');
    // Both stay mounted whatever the viewport, so a resize cannot remount anything (34.8).
    expect(primary.isConnected && compact.isConnected).toBe(true);
    expect(screen.getByRole('main').className).toContain('--compact-nav-height');
  });
});

describe('skip link and keyboard (33.3, 33.10)', () => {
  it('is the first focusable element and moves focus to main without changing the hash', async () => {
    const user = userEvent.setup();
    setup({ hash: '#/appliances' });
    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe('#/appliances');
  });

  it('tabs through the primary links in order and Enter navigates', async () => {
    const user = userEvent.setup();
    setup();
    await user.tab();
    for (const [label] of LINKS) {
      await user.tab();
      expect(
        within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
          name: label,
        })
      ).toHaveFocus();
    }
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
        name: 'Appliances',
      })
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(window.location.hash).toBe('#/appliances');
    });
  });
});

describe('current page (27.2)', () => {
  it.each(LINKS)(
    'marks only %s as current on %s with a non-color cue in both navs',
    (label, hash) => {
      setup({ hash });
      for (const name of ['Primary', 'Primary (compact)']) {
        const nav = screen.getByRole('navigation', { name });
        const current = within(nav)
          .getAllByRole('link')
          .filter((link) => link.getAttribute('aria-current') === 'page');
        expect(current.map((link) => link.textContent)).toEqual([label]);
        expect(current[0]).toHaveClass('border-primary', 'font-semibold');
        for (const link of within(nav).getAllByRole('link')) {
          if (link !== current[0]) expect(link).not.toHaveClass('font-semibold');
        }
      }
    }
  );

  it('marks nothing on an unknown hash', () => {
    setup({ hash: '#/nowhere' });
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(0);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('not found');
  });

  it('updates aria-current when the hash changes', async () => {
    const user = userEvent.setup();
    setup();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('link', { name: 'Scenarios' }));
    await waitFor(() => {
      expect(within(nav).getByRole('link', { name: 'Scenarios' })).toHaveAttribute(
        'aria-current',
        'page'
      );
    });
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current'
    );
  });

  it('treats a click on the current page link as a no-op', async () => {
    const user = userEvent.setup();
    setup({ hash: '#/settings' });
    const link = within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
      name: 'Settings',
    });
    const lengthBefore = window.history.length;
    await user.click(link);
    expect(window.location.hash).toBe('#/settings');
    expect(window.history.length).toBe(lengthBefore);
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
  });
});

describe('route focus contract (A-37)', () => {
  it('does not focus the heading on initial load, then focuses the h1 (not main) after navigation', async () => {
    const user = userEvent.setup();
    setup();
    expect(document.body).toHaveFocus();
    await user.click(
      within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', {
        name: 'Appliances',
      })
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'appliances' })).toHaveFocus();
    });
    expect(screen.getByRole('main')).not.toHaveFocus();
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('tabindex', '-1');
  });
});

describe('modal root (design §8.3)', () => {
  it('portals a dialog into #modal-root, inerts #app-root only, and restores it on close', async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.click(screen.getByRole('button', { name: 'Open dialog' }));
    const appRoot = container.querySelector('#app-root');
    const modalRoot = container.querySelector('#modal-root');
    const dialog = await screen.findByRole('dialog', { name: 'Sample dialog' });
    expect(modalRoot).toContainElement(dialog);
    expect(appRoot).not.toContainElement(dialog);
    expect(appRoot).toHaveAttribute('inert');
    expect(modalRoot).not.toHaveAttribute('inert');
    expect(dialog.closest('[inert]')).toBeNull();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appRoot).not.toHaveAttribute('inert');
    expect(screen.getByRole('button', { name: 'Open dialog' })).toHaveFocus();
  });
});

describe('global banners', () => {
  it('shows nothing in a healthy session', () => {
    setup();
    expect(within(notifications()).queryAllByRole('button')).toHaveLength(0);
    expect(notifications()).toBeEmptyDOMElement();
    expect(assertiveTexts()).toEqual([]);
  });

  it('shows the 20.5 warning with Export and no dismiss while writes fail, until a write succeeds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const { controller, storage, onExport } = setup();
    failWrite(controller, storage);
    const region = notifications();
    expect(within(region).getByText(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: /dismiss|close/i })).toBeNull();
    const buttons = within(region).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Export']);
    fireEvent.click(buttons[0]!);
    expect(onExport).toHaveBeenCalledTimes(1);

    // No timer removes it, and it follows the user to another page.
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(within(notifications()).getByText(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();
    act(() => {
      window.location.hash = '#/settings';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('settings');
    expect(within(notifications()).getByText(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();

    // 20.8: only a later successful write removes it.
    succeedWrite(controller, storage);
    expect(within(notifications()).queryByText(PERSISTENCE_WARNING_MESSAGE)).toBeNull();
  });

  it('without exportable data shows the warning with no export button, sentence or name, announced once (20.5, D-26)', async () => {
    expect(canExport(INVALID_DATA)).toBe(false);
    const { controller, storage, onExport } = setup({ data: INVALID_DATA });
    failWrite(controller, storage);
    const region = notifications();
    const message = within(region).getByText(PERSISTENCE_WARNING_NO_EXPORT_MESSAGE);
    expect(message).toBeVisible();
    const banner = message.closest('[role="alert"], [role="status"], div') ?? region;
    for (const scope of [region, banner]) {
      expect(scope.textContent).not.toMatch(/export/i);
      for (const element of [scope, ...scope.querySelectorAll('*')]) {
        expect(element.getAttribute('aria-label') ?? '').not.toMatch(/export/i);
        expect(element.getAttribute('title') ?? '').not.toMatch(/export/i);
      }
    }
    expect(within(region).queryByRole('button')).toBeNull();
    expect(within(region).queryByRole('button', { name: /export|dismiss|close/i })).toBeNull();
    expect(onExport).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([PERSISTENCE_WARNING_NO_EXPORT_MESSAGE]);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(assertiveTexts()).toEqual([PERSISTENCE_WARNING_NO_EXPORT_MESSAGE]);
    // Still persistent: it stays on another page.
    act(() => {
      window.location.hash = '#/settings';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(within(notifications()).getByText(PERSISTENCE_WARNING_NO_EXPORT_MESSAGE)).toBeVisible();
  });
  it('announces the 20.5 warning once, assertively, with no duplicate from the shell', async () => {
    const { controller, storage } = setup();
    failWrite(controller, storage);
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([PERSISTENCE_WARNING_MESSAGE]);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(assertiveTexts()).toEqual([PERSISTENCE_WARNING_MESSAGE]);
  });

  it('in a locked session shows the 20.5 warning and the exact 21.10 message, announced once assertively', async () => {
    setup({ locked: true, strict: true });
    const region = notifications();
    expect(within(region).getByText(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();
    expect(within(region).getByText(LOCKED_SESSION_MESSAGE)).toBeInTheDocument();
    expect(LOCKED_SESSION_MESSAGE).toBe(
      'Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data.'
    );
    expect(within(region).queryByRole('button', { name: /dismiss|close/i })).toBeNull();
    expect(
      within(region).queryByRole('region', { name: 'Data changed in another tab' })
    ).toBeNull();
    expect(within(region).queryByRole('button', { name: /load latest|replace saved/i })).toBeNull();
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([LOCKED_SESSION_MESSAGE]);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(assertiveTexts()).toEqual([LOCKED_SESSION_MESSAGE]);
  });

  it('shows the conflict banner from a normal session, announced exactly once', async () => {
    const { controller, storage } = setup({ strict: true });
    storage.inner.setItem(
      SNAPSHOT_STORAGE_KEY,
      serializeSnapshot(buildSnapshot({ ...DEMO_DATA, appliances: [] }, NOW)) + ' broken'
    );
    const detach = controller.attachWindowListeners(window);
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), { key: SNAPSHOT_STORAGE_KEY, storageArea: storage })
      );
    });
    detach();
    const banner = await within(notifications()).findByRole('region', {
      name: 'Data changed in another tab',
    });
    expect(within(banner).getByText(CROSS_TAB_CONFLICT_MESSAGE)).toBeInTheDocument();
    await waitFor(() => {
      expect(assertiveTexts()).toEqual([CROSS_TAB_CONFLICT_MESSAGE]);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(assertiveTexts()).toEqual([CROSS_TAB_CONFLICT_MESSAGE]);
  });

  it('shows nothing from the controller when the session has none (no banners, no announcements)', async () => {
    setup({ withController: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(notifications()).toBeEmptyDOMElement();
    expect(assertiveTexts()).toEqual([]);
  });
});
