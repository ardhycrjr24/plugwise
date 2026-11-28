/**
 * Helpers shared by the application-level persistence suites (Task 22.5): manual controller timers,
 * storage events, hash navigation and live-region counting. They drive the real app rendered by
 * `renderApp`; nothing here replaces production code.
 */
import { act, screen, within } from '@testing-library/react';
import type { PersistedData } from '@/domain/models/data-set';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import type { PersistenceTimers, TimerHandle } from '@/services/persistence-controller';
import { setHash } from './render-app';

export const STORED_AT = '2025-03-04T09:00:00.000Z';

/** The five pages with the name of their `h1` (27.1). */
export const PAGES = [
  ['#/dashboard', 'Dashboard'],
  ['#/appliances', 'Appliances'],
  ['#/simulator', 'Simulator'],
  ['#/scenarios', 'Scenarios'],
  ['#/settings', 'Settings'],
] as const;

/** The raw string a tab would have stored for `data`. */
export function rawSnapshotOf(data: PersistedData, at: string = STORED_AT): string {
  return serializeSnapshot(buildSnapshot(data, at));
}

/** Controller timers that run only when the test says so, with no real or fake clock. */
export function createManualTimers() {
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
    get pendingCount(): number {
      return pending.size;
    },
    /** Runs every armed timer, as if the quiet and the max-wait periods had both passed. */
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

/**
 * Delivers a `storage` event to `window`. jsdom's `StorageEvent` constructor accepts only its own
 * `Storage` objects as `storageArea`, so the injected double travels on a plain event that carries
 * the same two members the controller reads (`key`, `storageArea`).
 */
export function dispatchStorageEvent(
  storageArea: unknown,
  key: string | null = SNAPSHOT_STORAGE_KEY
): void {
  act(() => {
    window.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea }));
  });
}

export function dispatchPageHide(): void {
  act(() => {
    window.dispatchEvent(new Event('pagehide'));
  });
}

/** Fires `visibilitychange` with the given state, then restores the real visibility state. */
export function dispatchVisibilityChange(state: 'hidden' | 'visible'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  try {
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  } finally {
    Reflect.deleteProperty(document, 'visibilityState');
  }
}

/** Fires every event on which the controller flushes or checks storage. */
export function dispatchLifecycleEvents(): void {
  dispatchPageHide();
  dispatchVisibilityChange('hidden');
  dispatchVisibilityChange('visible');
  act(() => {
    window.dispatchEvent(new Event('pageshow'));
  });
}

export async function goTo(hash: string, heading: string): Promise<void> {
  act(() => {
    setHash(hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await screen.findByRole('heading', { level: 1, name: heading });
}

/** Lets pending live-region frames (announcements are added on the next animation frame) land. */
export async function settleAnnouncements(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

export type LiveRegion = 'live-assertive' | 'live-polite';

/** Every text currently in a live region. */
export function announcements(region: LiveRegion): string[] {
  return within(screen.getByTestId(region))
    .queryAllByText(/.+/)
    .map((element) => element.textContent ?? '');
}

export function announcementCount(region: LiveRegion, message: string): number {
  return announcements(region).filter((text) => text === message).length;
}

/** The banner (`data-tone` container) that holds `text`. */
export function bannerContaining(text: string): HTMLElement {
  // Scoped to the notifications region, so the live-region copy of the text is not a candidate.
  const notifications = screen.getByRole('region', { name: 'Notifications' });
  const banner = within(notifications).getByText(text).closest<HTMLElement>('[data-tone]');
  if (banner === null) throw new Error(`No banner contains "${text}"`);
  return banner;
}

/** Accessible names of every button and link on the page. */
export function controlNames(root: HTMLElement = document.body): string[] {
  return within(root)
    .queryAllByRole('button')
    .concat(within(root).queryAllByRole('link'))
    .map((element) => element.getAttribute('aria-label') ?? element.textContent ?? '');
}
