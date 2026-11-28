/**
 * Import pipeline before confirmation (requirements 23.1–23.17; design §7.8, DP-19, A-17).
 *
 * Order: size check (before reading, 23.3), read (23.12), blank or invalid JSON (23.2),
 * forbidden-key scan (23.8, OD-12), then `validateExportDocument`. Nothing here touches
 * application state or storage; a rejection carries messages and paths but never field values.
 */
import type { PersistedData } from '@/domain/models/data-set';
import { MAX_IMPORT_FILE_BYTES } from '@/domain/models/limits';
import { findForbiddenKeyPath, validateExportDocument } from '@/domain/validation';

/** The part of a `File` the pipeline uses, so tests can pass plain objects. */
export interface ImportSource {
  readonly size: number;
  text(): Promise<string>;
}

export interface ImportIssue {
  /** Zero-based JSON path such as `appliances[2].powerWatts`; `$` is the document itself. */
  readonly path: string;
  readonly message: string;
}

export type ImportRejectionReason =
  'tooLarge' | 'unreadable' | 'invalidJson' | 'forbiddenKey' | 'invalid';

export interface ImportRejection {
  readonly ok: false;
  readonly reason: ImportRejectionReason;
  /** One sentence naming the rejection. */
  readonly summary: string;
  /** At most `MAX_SHOWN_IMPORT_ISSUES`, in validation order. */
  readonly issues: readonly ImportIssue[];
  /** Errors beyond the shown ones (DP-19). */
  readonly hiddenIssueCount: number;
}

export interface PreparedImport {
  readonly ok: true;
  readonly data: PersistedData;
}

export type ImportOutcome = PreparedImport | ImportRejection;

export const MAX_SHOWN_IMPORT_ISSUES = 20;
export const IMPORT_TOO_LARGE_MESSAGE = 'The file is larger than the 5 MB limit.';
export const IMPORT_UNREADABLE_MESSAGE = 'The file could not be read.';
export const IMPORT_INVALID_JSON_MESSAGE = 'The file is not valid JSON.';
export const IMPORT_FORBIDDEN_KEY_MESSAGE = 'The file contains a disallowed key.';
export const IMPORT_INVALID_MESSAGE = 'The file cannot be imported.';

const ROOT_PATH = '$';

function reject(
  reason: ImportRejectionReason,
  summary: string,
  issues: readonly ImportIssue[] = []
): ImportRejection {
  return {
    ok: false,
    reason,
    summary,
    issues: issues.slice(0, MAX_SHOWN_IMPORT_ISSUES),
    hiddenIssueCount: Math.max(0, issues.length - MAX_SHOWN_IMPORT_ISSUES),
  };
}

/**
 * Checks one selected file and returns the validated data or the reason it was rejected. Never
 * throws and never changes anything.
 *
 * @param file - the selected file
 */
export async function prepareImport(file: ImportSource): Promise<ImportOutcome> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return reject('tooLarge', IMPORT_TOO_LARGE_MESSAGE);
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return reject('unreadable', IMPORT_UNREADABLE_MESSAGE);
  }
  if (text.trim() === '') {
    return reject('invalidJson', IMPORT_INVALID_JSON_MESSAGE);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return reject('invalidJson', IMPORT_INVALID_JSON_MESSAGE);
  }
  const forbiddenPath = findForbiddenKeyPath(parsed);
  if (forbiddenPath !== null) {
    return reject('forbiddenKey', IMPORT_FORBIDDEN_KEY_MESSAGE, [
      { path: forbiddenPath, message: 'This key is not allowed anywhere in the data.' },
    ]);
  }
  const result = validateExportDocument(parsed);
  if (result.isValid) {
    return { ok: true, data: result.value };
  }
  const issues = Object.entries(result.errors).map(([path, message]) => ({
    path: path === '' ? ROOT_PATH : path,
    message,
  }));
  return reject('invalid', IMPORT_INVALID_MESSAGE, issues);
}
