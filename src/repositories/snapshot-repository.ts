/**
 * Storage_Repository (design §7.1, requirements 20.1, 20.2, 20.4, 21.1, 21.3, 21.5, 21.9).
 *
 * Reads, validates and writes the single Application_Snapshot through an injected `StorageLike`.
 * Unreadable stored data is reported with its original raw string and is never modified here.
 * There is deliberately no `readBackup` or `removeBackup`: the backup is never deleted (21.9, D-18).
 */
import type { ApplicationSnapshot, PersistedData } from '@/domain/models/data-set';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import { validateSnapshot } from '@/domain/validation/data-set';

import { MIGRATIONS, migrateToCurrentVersion, type MigrationRegistry } from './migrations';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from './storage-keys';
import type { StorageLike } from './storage-like';

/** Why a stored value is unreadable (21.3). The wording of this union is an implementation choice. */
export type UnreadableReason =
  | 'notJson' // (a) not parseable JSON, including an empty string
  | 'invalidData' // (b) a record or field fails validation, or the migrated data does
  | 'missingVersion' // (c)
  | 'unsupportedVersion' // (d) not "1.0", newer than "1.0", or no migration defined
  | 'migrationFailed'; // 21.5

export type ReadOutcome =
  | { kind: 'empty' }
  | { kind: 'valid'; snapshot: ApplicationSnapshot; raw: string }
  | { kind: 'unreadable'; raw: string; reason: UnreadableReason }
  | { kind: 'unavailable' };

export type WriteFailureReason = 'quota' | 'unavailable' | 'serialization';

export type WriteOutcome = { ok: true; raw: string } | { ok: false; reason: WriteFailureReason };

export interface SnapshotRepository {
  read(): ReadOutcome;
  readRaw(): string | null | { unavailable: true };
  write(data: PersistedData, lastModified: string): WriteOutcome;
  writeBackup(raw: string): WriteOutcome;
}

export interface SnapshotRepositoryOptions {
  /** Migration registry; defaults to the production `MIGRATIONS` (empty). */
  migrations?: MigrationRegistry;
}

const LEGACY_QUOTA_CODE = 22;
const FIREFOX_QUOTA_CODE = 1014;
const QUOTA_ERROR_NAMES: readonly string[] = ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'];

function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code } = error as { readonly name?: unknown; readonly code?: unknown };
  return (
    (typeof name === 'string' && QUOTA_ERROR_NAMES.includes(name)) ||
    code === LEGACY_QUOTA_CODE ||
    code === FIREFOX_QUOTA_CODE
  );
}

function writeRaw(storage: StorageLike, key: string, raw: string): WriteOutcome {
  try {
    storage.setItem(key, raw);
  } catch (error) {
    return { ok: false, reason: isQuotaError(error) ? 'quota' : 'unavailable' };
  }
  return { ok: true, raw };
}

export function createSnapshotRepository(
  storage: StorageLike,
  options: SnapshotRepositoryOptions = {}
): SnapshotRepository {
  const migrations = options.migrations ?? MIGRATIONS;

  function readRaw(): string | null | { unavailable: true } {
    try {
      return storage.getItem(SNAPSHOT_STORAGE_KEY);
    } catch {
      return { unavailable: true };
    }
  }

  function read(): ReadOutcome {
    const raw = readRaw();
    if (raw === null) return { kind: 'empty' };
    if (typeof raw === 'object') return { kind: 'unavailable' };

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { kind: 'unreadable', raw, reason: 'notJson' };
    }

    const migrated = migrateToCurrentVersion(parsed, migrations);
    if (!migrated.ok) return { kind: 'unreadable', raw, reason: migrated.reason };

    const validation = validateSnapshot(migrated.value);
    if (!validation.isValid) return { kind: 'unreadable', raw, reason: 'invalidData' };
    return { kind: 'valid', snapshot: validation.value, raw };
  }

  function write(data: PersistedData, lastModified: string): WriteOutcome {
    let raw: string;
    try {
      raw = serializeSnapshot(buildSnapshot(data, lastModified));
    } catch {
      return { ok: false, reason: 'serialization' };
    }
    return writeRaw(storage, SNAPSHOT_STORAGE_KEY, raw);
  }

  function writeBackup(raw: string): WriteOutcome {
    return writeRaw(storage, SNAPSHOT_BACKUP_STORAGE_KEY, raw);
  }

  return { read, readRaw, write, writeBackup };
}
