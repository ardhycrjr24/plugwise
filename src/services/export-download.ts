/**
 * Export download (requirements 22.1–22.7, 24.5, 26.6; design §7.7, DP-18).
 *
 * `exportDataFile` builds the Export_File from in-memory data with the domain functions and hands
 * the text to a `FileDownloader`. It never dispatches, never reads or writes storage (22.6) and
 * never throws: a failure returns `{ ok: false }` (22.7). `downloadTextFile` is the browser
 * implementation; tests inject their own `FileDownloader`.
 */
import type { PersistedData } from '@/domain/models/data-set';
import {
  buildExportFile,
  exportFileName,
  serializeExportFile,
} from '@/domain/serialization/export-file';
import { canExport } from '@/domain/serialization/snapshot';

/** Starts the download of `text` as a file named `fileName`. May throw when the browser refuses. */
export type FileDownloader = (fileName: string, text: string) => void;

export type ExportOutcome =
  { readonly ok: true; readonly fileName: string } | { readonly ok: false };

const JSON_MIME_TYPE = 'application/json';
const REVOKE_DELAY_MS = 0;

/** Blob, object URL and a temporary `<a download>` click; the URL is revoked on a later tick. */
export const downloadTextFile: FileDownloader = (fileName, text) => {
  const url = URL.createObjectURL(new Blob([text], { type: JSON_MIME_TYPE }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.hidden = true;
    document.body.appendChild(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
    }
  } finally {
    // A function argument, not a string, so no code is evaluated (32.5).
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, REVOKE_DELAY_MS);
  }
};

/**
 * Exports `data` unchanged. Data that fails the snapshot check is not exported (design §7.1,
 * D-26): the file would not import again.
 *
 * @param data - the in-memory data set
 * @param now - export time; the UTC instant is `exportedAt` and the local date names the file
 * @param download - the browser download, or a test double
 */
export function exportDataFile(
  data: PersistedData,
  now: Date,
  download: FileDownloader
): ExportOutcome {
  try {
    if (!canExport(data)) return { ok: false };
    const fileName = exportFileName(now);
    download(fileName, serializeExportFile(buildExportFile(data, now.toISOString())));
    return { ok: true, fileName };
  } catch {
    return { ok: false };
  }
}
