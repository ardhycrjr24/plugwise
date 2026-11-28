/**
 * Renders the real application root (Task 22.3): the same `prepareApp` (late-bound host, then
 * `bootstrap`), `App`, StrictMode and React root error options as `src/main.tsx`. Storage, clock,
 * id source, timers and the initial hash are injected; no `RouteOutlet`, `AppShell` or provider is
 * replaced. The hash is set before bootstrap runs, so the empty-hash redirect (27.8) behaves as
 * in the browser, and the original hash is restored after each test.
 */
import { render, type RenderResult } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { App } from '@/app';
import { prepareApp, type PreparedApp } from '@/app/boot-app';
import { createRootErrorHandlers } from '@/app/root-error-handlers';
import type { FileDownloader } from '@/services/export-download';
import type { StorageLike } from '@/repositories/storage-like';
import type { PersistenceTimers } from '@/services/persistence-controller';
import { logError } from '@/services/log-error';
import { fixedClock, sequentialIds } from './app-harness';
import { createSpyStorage, type SpyStorage } from './memory-storage';
export interface RenderAppOptions {
  /** Storage double; `null` models storage that cannot be obtained (21.7). Defaults to an empty spy. */
  readonly storage?: StorageLike | null;
  /** Initial `location.hash` (for example `#/appliances`); `''` removes the hash. */
  readonly hash?: string;
  readonly now?: () => Date;
  readonly newId?: () => string;
  readonly timers?: PersistenceTimers;
  /** Replaces the browser download used by every export (the real one needs a browser). */
  readonly download?: FileDownloader;
  /** Runs after the hash is set and before `bootstrap` (spies that must see startup). */
  readonly beforeBootstrap?: () => void;
}
export interface AppRenderResult extends RenderResult {
  readonly storage: StorageLike | null;
  readonly prepared: PreparedApp;
}
const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
/** Sets the hash without waiting for the asynchronous `hashchange` jsdom would fire. */
export function setHash(hash: string): void {
  const base = `${window.location.pathname}${window.location.search}`;
  window.history.replaceState(null, '', `${base}${hash}`);
}
afterEach(() => {
  window.history.replaceState(null, '', originalUrl);
});
export function renderApp(options: RenderAppOptions = {}): AppRenderResult {
  const storage: SpyStorage | StorageLike | null =
    options.storage === undefined ? createSpyStorage() : options.storage;
  // jsdom does not implement scrolling; the focus-after-navigation step calls it.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  setHash(options.hash ?? '#/dashboard');
  options.beforeBootstrap?.();
  const prepared = prepareApp({
    storage,
    clock: options.now ?? fixedClock,
    newId: options.newId ?? sequentialIds(),
    location: window.location,
    history: window.history,
    ...(options.timers === undefined ? {} : { timers: options.timers }),
  });
  const deps =
    options.download === undefined
      ? prepared.deps
      : { ...prepared.deps, download: options.download };
  // Testing Library rejects `onUncaughtError` (its `render` throws uncaught errors itself), so
  // only the other two production handlers are passed; `main.tsx` passes all three.
  const { onCaughtError, onRecoverableError } = createRootErrorHandlers(logError);
  const result = render(<App boot={prepared.boot} deps={deps} />, {
    reactStrictMode: true,
    onCaughtError,
    onRecoverableError,
  });
  return { ...result, storage, prepared };
}
