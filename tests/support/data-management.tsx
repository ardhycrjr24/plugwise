/**
 * Helpers for the Settings → Your data suites of Task 28.2 (`export-import.test.tsx`,
 * `import-rejections.test.tsx`). They drive the real application root through `renderApp`; the only
 * injected parts are storage, timers, clock and the download function.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { PersistedData } from '@/domain/models/data-set';
import { buildExportFile, serializeExportFile } from '@/domain/serialization/export-file';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { goTo } from './app-persistence';
import { FIXED_NOW } from './app-harness';
import { createSpyStorage, createThrowingStorage, type SpyStorage } from './memory-storage';
import { renderApp, type RenderAppOptions } from './render-app';

export type User = ReturnType<typeof userEvent.setup>;
export type DownloadSpy = ReturnType<typeof vi.fn<(fileName: string, text: string) => void>>;

/** The Export_File text the app produces for `data` with the fixed test clock. */
export function exportText(data: PersistedData): string {
  return serializeExportFile(buildExportFile(data, FIXED_NOW));
}

export function jsonFile(content: unknown, name = 'plugwise.json'): File {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return new File([text], name, { type: 'application/json' });
}

export const yourData = () => within(screen.getByRole('region', { name: 'Your data' }));
export const importInput = (): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>('Import data');

export interface SettingsRenderOptions extends Omit<RenderAppOptions, 'download' | 'storage'> {
  readonly storage?: SpyStorage;
}

/** The app on the Settings page with a spy download; storage defaults to an empty spy. */
export function renderSettings(options: SettingsRenderOptions = {}) {
  const download: DownloadSpy = vi.fn<(fileName: string, text: string) => void>();
  const storage = options.storage ?? createSpyStorage();
  const view = renderApp({ hash: '#/settings', ...options, download, storage });
  return { ...view, download, storage };
}

export async function upload(user: User, file: File): Promise<void> {
  await user.upload(importInput(), file);
}

/** Confirms the import dialog that a valid file opens. */
export async function confirmImport(user: User): Promise<void> {
  const dialog = await screen.findByRole('dialog', { name: 'Replace all data?' });
  await user.click(within(dialog).getByRole('button', { name: 'Replace my data' }));
}

/** Clicks the Settings "Export" and returns the text handed to the download. */
export async function exportFromSettings(user: User, download: DownloadSpy): Promise<string> {
  const before = download.mock.calls.length;
  await user.click(yourData().getByRole('button', { name: 'Export' }));
  if (download.mock.calls.length !== before + 1) throw new Error('Export did not download once');
  const text = download.mock.calls[before]?.[1];
  if (text === undefined) throw new Error('Export produced no text');
  return text;
}

export async function expectApplianceNames(names: readonly string[]): Promise<void> {
  await goTo('#/appliances', 'Appliances');
  const main = within(screen.getByRole('main'));
  for (const name of names) {
    if (main.queryAllByText(name).length === 0) throw new Error(`"${name}" is not listed`);
  }
}

/** Unreadable snapshot with a failing backup write: the Recovery_Screen, then "Load Demo Data". */
export function lockedStorage() {
  return createThrowingStorage(
    { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
    { [SNAPSHOT_STORAGE_KEY]: '{not json' }
  );
}

export async function renderLockedSettings(user: User) {
  const storage = lockedStorage();
  const view = renderSettings({ storage, hash: '#/appliances' });
  await user.click(screen.getByRole('button', { name: 'Load Demo Data' }));
  await goTo('#/settings', 'Settings');
  storage.clearCalls();
  return { ...view, storage };
}
