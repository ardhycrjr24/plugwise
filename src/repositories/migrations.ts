/**
 * Snapshot schema migrations (requirement 21.5, design §7.3).
 *
 * A migration is keyed by its source version and returns the parsed value in the next version.
 * The registry is empty in the MVP because `'1.0'` is the first version.
 */
import { SCHEMA_VERSION } from '@/domain/models/limits';

export const CURRENT_SNAPSHOT_VERSION = SCHEMA_VERSION;

export type SnapshotMigration = (raw: unknown) => unknown;
export type MigrationRegistry = Readonly<Record<string, SnapshotMigration>>;

export const MIGRATIONS: MigrationRegistry = {};

export type MigrationFailureReason = 'missingVersion' | 'unsupportedVersion' | 'migrationFailed';

export type MigrationResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: MigrationFailureReason };

const VERSION_PATTERN = /^\d+(\.\d+)*$/;

function readVersion(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  if (!Object.prototype.hasOwnProperty.call(value, 'version')) return null;
  const version = (value as { readonly version?: unknown }).version;
  return typeof version === 'string' ? version : null;
}

function hasVersionKey(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.prototype.hasOwnProperty.call(value, 'version')
  );
}

/** True when `version` is a dotted numeric version strictly above the current one. */
function isNewerThanCurrent(version: string): boolean {
  if (!VERSION_PATTERN.test(version)) return false;
  const left = version.split('.').map(Number);
  const right = CURRENT_SNAPSHOT_VERSION.split('.').map(Number);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

/**
 * Applies migrations in sequence, by source version, until the value reports version `'1.0'`.
 * Each output feeds the next step. A missing or non-string version, a newer version, a version
 * without a migration, a migration that throws, and a migration that does not advance to a new
 * version (including loops) all return a failure; this function never throws.
 *
 * @param raw - the parsed stored value
 * @param registry - migrations by source version; tests pass a fake registry
 */
export function migrateToCurrentVersion(
  raw: unknown,
  registry: MigrationRegistry = MIGRATIONS
): MigrationResult {
  let current = raw;
  const visited = new Set<string>();
  for (;;) {
    const version = readVersion(current);
    if (version === null) {
      return {
        ok: false,
        reason: hasVersionKey(current) ? 'unsupportedVersion' : 'missingVersion',
      };
    }
    if (version === CURRENT_SNAPSHOT_VERSION) return { ok: true, value: current };
    if (isNewerThanCurrent(version) || visited.has(version)) {
      return { ok: false, reason: 'unsupportedVersion' };
    }
    visited.add(version);
    if (!Object.prototype.hasOwnProperty.call(registry, version)) {
      return { ok: false, reason: 'unsupportedVersion' };
    }
    const migrate = registry[version];
    if (migrate === undefined) return { ok: false, reason: 'unsupportedVersion' };
    try {
      current = migrate(current);
    } catch {
      return { ok: false, reason: 'migrationFailed' };
    }
  }
}
