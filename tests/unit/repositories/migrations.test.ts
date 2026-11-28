import { describe, expect, it } from 'vitest';

import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot } from '@/domain/serialization/snapshot';
import {
  CURRENT_SNAPSHOT_VERSION,
  MIGRATIONS,
  migrateToCurrentVersion,
  type MigrationRegistry,
} from '@/repositories/migrations';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';

import { createSpyStorage } from '../../support/memory-storage';

const LAST_MODIFIED = '2025-01-15T10:30:00.000Z';

function currentSnapshot(): ReturnType<typeof buildSnapshot> {
  return buildSnapshot(DEMO_DATA, LAST_MODIFIED);
}

/** A 0.9 document that carries the current snapshot body under `body`. */
function oldDocument(version: string): { version: string; body: unknown } {
  return { version, body: currentSnapshot() };
}

function bodyOf(raw: unknown): unknown {
  if (typeof raw === 'object' && raw !== null && 'body' in raw) return raw.body;
  throw new Error('test document has no body');
}

describe('migrateToCurrentVersion (fake registry, 21.5)', () => {
  it('returns a current-version value unchanged without calling any migration', () => {
    const calls: unknown[] = [];
    const registry: MigrationRegistry = {
      '1.0': (raw) => {
        calls.push(raw);
        return raw;
      },
    };
    const snapshot = currentSnapshot();

    const result = migrateToCurrentVersion(snapshot, registry);

    expect(result).toEqual({ ok: true, value: snapshot });
    expect(result.ok && result.value === snapshot).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('migrates 0.9 to 1.0 and returns the migration output', () => {
    const input = oldDocument('0.9');
    const registry: MigrationRegistry = { '0.9': (raw) => bodyOf(raw) };

    const result = migrateToCurrentVersion(input, registry);

    expect(result).toEqual({ ok: true, value: currentSnapshot() });
  });

  it('chains 0.8 -> 0.9 -> 1.0 and feeds each step the previous step output', () => {
    const inputs: { step: string; value: unknown }[] = [];
    const first = { version: '0.8', payload: 'original' };
    const second = { version: '0.9', payload: 'after-0.8' };
    const final = currentSnapshot();
    const registry: MigrationRegistry = {
      '0.8': (raw) => {
        inputs.push({ step: '0.8', value: raw });
        return second;
      },
      '0.9': (raw) => {
        inputs.push({ step: '0.9', value: raw });
        return final;
      },
    };

    const result = migrateToCurrentVersion(first, registry);

    expect(result).toEqual({ ok: true, value: final });
    expect(inputs).toHaveLength(2);
    expect(inputs[0]?.step).toBe('0.8');
    expect(inputs[0]?.value).toBe(first);
    expect(inputs[1]?.step).toBe('0.9');
    expect(inputs[1]?.value).toBe(second);
  });

  it('reports migrationFailed when a migration throws, without throwing itself', () => {
    const registry: MigrationRegistry = {
      '0.9': () => {
        throw new Error('boom');
      },
    };

    expect(migrateToCurrentVersion(oldDocument('0.9'), registry)).toEqual({
      ok: false,
      reason: 'migrationFailed',
    });
  });

  it('reports migrationFailed when a later step of a chain throws', () => {
    const registry: MigrationRegistry = {
      '0.8': () => ({ version: '0.9' }),
      '0.9': () => {
        throw new Error('second step failed');
      },
    };

    expect(migrateToCurrentVersion({ version: '0.8' }, registry)).toEqual({
      ok: false,
      reason: 'migrationFailed',
    });
  });

  it('rejects a migration that keeps the same version (does not advance)', () => {
    let calls = 0;
    const registry: MigrationRegistry = {
      '0.9': () => {
        calls += 1;
        return { version: '0.9' };
      },
    };

    expect(migrateToCurrentVersion({ version: '0.9' }, registry)).toEqual({
      ok: false,
      reason: 'unsupportedVersion',
    });
    expect(calls).toBe(1);
  });

  it('rejects a migration cycle 0.8 -> 0.9 -> 0.8', () => {
    let calls = 0;
    const registry: MigrationRegistry = {
      '0.8': () => {
        calls += 1;
        return { version: '0.9' };
      },
      '0.9': () => {
        calls += 1;
        return { version: '0.8' };
      },
    };

    expect(migrateToCurrentVersion({ version: '0.8' }, registry)).toEqual({
      ok: false,
      reason: 'unsupportedVersion',
    });
    expect(calls).toBe(2);
  });

  it('rejects a migration whose output has no version', () => {
    const registry: MigrationRegistry = { '0.9': () => ({ appliances: [] }) };

    expect(migrateToCurrentVersion({ version: '0.9' }, registry)).toEqual({
      ok: false,
      reason: 'missingVersion',
    });
  });

  it.each(['1.1', '2.0', '1.0.1', '10.0', '1.00.1'])(
    'rejects newer version %s without calling a migration registered for it',
    (version) => {
      let calls = 0;
      const registry: MigrationRegistry = {
        [version]: (raw) => {
          calls += 1;
          return raw;
        },
      };

      expect(migrateToCurrentVersion({ version }, registry)).toEqual({
        ok: false,
        reason: 'unsupportedVersion',
      });
      expect(calls).toBe(0);
    }
  );

  it('rejects an older version that has no migration', () => {
    expect(migrateToCurrentVersion({ version: '0.9' }, { '0.8': (raw) => raw })).toEqual({
      ok: false,
      reason: 'unsupportedVersion',
    });
  });

  it('does not treat inherited object properties as migrations', () => {
    expect(migrateToCurrentVersion({ version: 'toString' }, {})).toEqual({
      ok: false,
      reason: 'unsupportedVersion',
    });
    expect(migrateToCurrentVersion({ version: 'constructor' }, {})).toEqual({
      ok: false,
      reason: 'unsupportedVersion',
    });
  });

  it('reports missingVersion for non-objects and objects without a version key', () => {
    for (const value of [null, undefined, 42, 'text', true, [], [{ version: '1.0' }], {}]) {
      expect(migrateToCurrentVersion(value, {})).toEqual({ ok: false, reason: 'missingVersion' });
    }
  });

  it('reports unsupportedVersion when the version key is not a string', () => {
    for (const version of [1, 1.0, null, undefined, {}, ['1.0'], true]) {
      expect(migrateToCurrentVersion({ version }, {})).toEqual({
        ok: false,
        reason: 'unsupportedVersion',
      });
    }
  });
});

describe('production migration registry', () => {
  it('is empty because 1.0 is the first schema version', () => {
    expect(CURRENT_SNAPSHOT_VERSION).toBe('1.0');
    expect(Object.keys(MIGRATIONS)).toHaveLength(0);
  });

  it('rejects every older version through the default registry and is not mutated by it', () => {
    expect(migrateToCurrentVersion({ version: '0.9' })).toEqual({
      ok: false,
      reason: 'unsupportedVersion',
    });
    expect(Object.keys(MIGRATIONS)).toHaveLength(0);
  });
});

describe('repository with an injected migration registry', () => {
  it('reads a 0.9 value as valid through the migration and keeps the stored raw string', () => {
    const raw = JSON.stringify(oldDocument('0.9'));
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    const repository = createSnapshotRepository(storage, {
      migrations: { '0.9': (value) => bodyOf(value) },
    });

    const outcome = repository.read();

    expect(outcome.kind).toBe('valid');
    if (outcome.kind === 'valid') {
      expect(outcome.snapshot).toEqual(currentSnapshot());
      expect(outcome.raw).toBe(raw);
    }
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
  });

  it('reports unreadable migrationFailed with the original raw string when a migration throws', () => {
    const raw = JSON.stringify(oldDocument('0.9'));
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    const repository = createSnapshotRepository(storage, {
      migrations: {
        '0.9': () => {
          throw new Error('boom');
        },
      },
    });

    expect(repository.read()).toEqual({ kind: 'unreadable', raw, reason: 'migrationFailed' });
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
  });

  it('reports unreadable invalidData when the migrated value fails validation', () => {
    const raw = JSON.stringify(oldDocument('0.9'));
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    const repository = createSnapshotRepository(storage, {
      migrations: { '0.9': () => ({ version: '1.0', appliances: 'not a list' }) },
    });

    expect(repository.read()).toEqual({ kind: 'unreadable', raw, reason: 'invalidData' });
  });
});
