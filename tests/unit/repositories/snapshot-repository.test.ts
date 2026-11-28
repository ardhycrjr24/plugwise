import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import {
  createSnapshotRepository,
  type ReadOutcome,
  type UnreadableReason,
} from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import type { StorageLike } from '@/repositories/storage-like';

import { arbPersistedData, PROPERTY_NUM_RUNS } from '../../support/arbitraries';
import {
  MemoryStorage,
  createSpyStorage,
  createThrowingStorage,
} from '../../support/memory-storage';

const LAST_MODIFIED = '2025-01-15T10:30:00.000Z';
const OTHER_MODIFIED = '2026-02-03T04:05:06.007Z';
const MIN_RUNS = 100;

function validSnapshot(): ReturnType<typeof buildSnapshot> {
  return buildSnapshot(DEMO_DATA, LAST_MODIFIED);
}

function validRaw(): string {
  return serializeSnapshot(validSnapshot());
}

/** The valid snapshot as a plain record, for building structurally broken variants. */
function snapshotRecord(): Record<string, unknown> {
  const parsed: unknown = JSON.parse(validRaw());
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('snapshot is not an object');
  }
  return Object.fromEntries(Object.entries(parsed));
}

function without(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([entryKey]) => entryKey !== key));
}

function storageError(name: string, code?: number): () => Error {
  return () => {
    const error = new Error(`storage failed: ${name}`);
    error.name = name;
    return code === undefined ? error : Object.assign(error, { code });
  };
}

// ---------------------------------------------------------------------------------------------
// read()
// ---------------------------------------------------------------------------------------------

describe('read()', () => {
  it('returns empty when the snapshot key is absent (21.2)', () => {
    const storage = createSpyStorage();

    expect(createSnapshotRepository(storage).read()).toEqual({ kind: 'empty' });
    expect(storage.callsOf('getItem').map((call) => call.key)).toEqual([SNAPSHOT_STORAGE_KEY]);
  });

  it('returns a valid outcome with the validated snapshot and the stored raw string (21.8)', () => {
    const raw = validRaw();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });

    const outcome = createSnapshotRepository(storage).read();

    expect(outcome).toEqual({ kind: 'valid', snapshot: validSnapshot(), raw });
    if (outcome.kind === 'valid') {
      expect(outcome.snapshot.isDemoData).toBe(true);
      expect(outcome.snapshot.settings.isExampleTariff).toBe(true);
      expect(outcome.snapshot.lastModified).toBe(LAST_MODIFIED);
    }
  });

  it('keeps Overrides keyed by an unknown Appliance id (DP-12)', () => {
    const base = validSnapshot();
    const scenario = {
      id: 'orphan-scenario',
      name: 'Orphan',
      description: '',
      applianceOverrides: { 'no-such-appliance': { hoursPerDay: 2 } },
      createdAt: LAST_MODIFIED,
    };
    const data: PersistedData = { ...base, scenarios: [scenario] };
    const storage = new MemoryStorage();
    const repository = createSnapshotRepository(storage);

    const written = repository.write(data, LAST_MODIFIED);
    const outcome = repository.read();

    expect(written.ok).toBe(true);
    expect(outcome.kind).toBe('valid');
    if (outcome.kind === 'valid') {
      expect(outcome.snapshot.scenarios[0]?.applianceOverrides).toEqual({
        'no-such-appliance': { hoursPerDay: 2 },
      });
    }
  });

  const unreadableCases: readonly {
    readonly label: string;
    readonly condition: string;
    readonly raw: string;
    readonly reason: UnreadableReason;
  }[] = [
    { label: 'corrupt JSON', condition: '21.3(a)', raw: '{"version": "1.0"', reason: 'notJson' },
    { label: 'plain text', condition: '21.3(a)', raw: 'hello world', reason: 'notJson' },
    { label: 'empty string', condition: '21.3(a)', raw: '', reason: 'notJson' },
    {
      label: 'structurally invalid snapshot',
      condition: '21.3(b)',
      raw: JSON.stringify({ version: '1.0' }),
      reason: 'invalidData',
    },
    {
      label: 'a record failing validation',
      condition: '21.3(b)',
      raw: JSON.stringify({
        ...snapshotRecord(),
        appliances: [{ ...DEMO_DATA.appliances[0], powerWatts: 0 }],
      }),
      reason: 'invalidData',
    },
    {
      label: 'non-boolean isDemoData',
      condition: '21.3(b)',
      raw: JSON.stringify({ ...snapshotRecord(), isDemoData: 'yes' }),
      reason: 'invalidData',
    },
    {
      label: 'missing version',
      condition: '21.3(c)',
      raw: JSON.stringify(without(snapshotRecord(), 'version')),
      reason: 'missingVersion',
    },
    { label: 'JSON null', condition: '21.3(c)', raw: 'null', reason: 'missingVersion' },
    { label: 'JSON array', condition: '21.3(c)', raw: '[]', reason: 'missingVersion' },
    { label: 'JSON number', condition: '21.3(c)', raw: '42', reason: 'missingVersion' },
    {
      label: 'non-string version',
      condition: '21.3(d)',
      raw: JSON.stringify({ ...snapshotRecord(), version: 1 }),
      reason: 'unsupportedVersion',
    },
    {
      label: 'newer version 2.0',
      condition: '21.3(d)',
      raw: JSON.stringify({ ...snapshotRecord(), version: '2.0' }),
      reason: 'unsupportedVersion',
    },
    {
      label: 'newer version 1.1',
      condition: '21.3(d)',
      raw: JSON.stringify({ ...snapshotRecord(), version: '1.1' }),
      reason: 'unsupportedVersion',
    },
    {
      label: 'older version without a migration',
      condition: '21.3(d)',
      raw: JSON.stringify({ ...snapshotRecord(), version: '0.9' }),
      reason: 'unsupportedVersion',
    },
    {
      label: 'unknown version text',
      condition: '21.3(d)',
      raw: JSON.stringify({ ...snapshotRecord(), version: 'abc' }),
      reason: 'unsupportedVersion',
    },
  ];

  it.each(unreadableCases)(
    'reports $label as unreadable ($condition) with the original raw string and writes nothing',
    ({ raw, reason }) => {
      const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });

      const outcome = createSnapshotRepository(storage).read();

      expect(outcome).toEqual({ kind: 'unreadable', raw, reason });
      expect(storage.callsOf('setItem')).toHaveLength(0);
      expect(storage.callsOf('removeItem')).toHaveLength(0);
      expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
      expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    }
  );

  it('reports migration problems as unreadable with the original raw string (21.5)', () => {
    const raw = JSON.stringify({ ...snapshotRecord(), version: '0.9' });
    const cases: readonly {
      readonly migrations: Readonly<Record<string, (value: unknown) => unknown>>;
      readonly reason: UnreadableReason;
    }[] = [
      {
        migrations: {
          '0.9': () => {
            throw new Error('boom');
          },
        },
        reason: 'migrationFailed',
      },
      { migrations: { '0.9': (value) => value }, reason: 'unsupportedVersion' },
      {
        migrations: { '0.9': () => ({ version: '1.0', appliances: 'broken' }) },
        reason: 'invalidData',
      },
    ];

    for (const { migrations, reason } of cases) {
      const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });

      expect(createSnapshotRepository(storage, { migrations }).read()).toEqual({
        kind: 'unreadable',
        raw,
        reason,
      });
      expect(storage.callsOf('setItem')).toHaveLength(0);
      expect(storage.callsOf('removeItem')).toHaveLength(0);
    }
  });

  it('reports unavailable when getItem throws (21.7) and writes nothing', () => {
    const storage = createThrowingStorage({ methods: ['getItem'] });

    expect(createSnapshotRepository(storage).read()).toEqual({ kind: 'unavailable' });
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
  });

  it('reports unavailable when every storage method throws', () => {
    const storage = createThrowingStorage();

    expect(createSnapshotRepository(storage).read()).toEqual({ kind: 'unavailable' });
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
  });

  it('never calls setItem or removeItem for any stored value', () => {
    const raws = [
      validRaw(),
      '',
      '{',
      'null',
      JSON.stringify({ version: '9.9' }),
      JSON.stringify({ version: '1.0' }),
    ];
    for (const raw of raws) {
      const storage = createSpyStorage({
        [SNAPSHOT_STORAGE_KEY]: raw,
        [SNAPSHOT_BACKUP_STORAGE_KEY]: 'previous backup',
      });
      createSnapshotRepository(storage).read();
      expect(storage.callsOf('setItem')).toHaveLength(0);
      expect(storage.callsOf('removeItem')).toHaveLength(0);
      expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('previous backup');
    }
    const absent = createSpyStorage();
    createSnapshotRepository(absent).read();
    expect(absent.callsOf('setItem')).toHaveLength(0);
    expect(absent.callsOf('removeItem')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------
// readRaw()
// ---------------------------------------------------------------------------------------------

describe('readRaw()', () => {
  it('returns the stored string', () => {
    const raw = validRaw();
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });

    expect(createSnapshotRepository(storage).readRaw()).toBe(raw);
    expect(storage.calls.map((call) => [call.method, call.key])).toEqual([
      ['getItem', SNAPSHOT_STORAGE_KEY],
    ]);
  });

  it('returns null when nothing is stored', () => {
    expect(createSnapshotRepository(new MemoryStorage()).readRaw()).toBeNull();
  });

  it('returns { unavailable: true } when getItem throws', () => {
    expect(createSnapshotRepository(createThrowingStorage()).readRaw()).toEqual({
      unavailable: true,
    });
  });

  it('does not parse or migrate: an invalid JSON string is returned verbatim', () => {
    const raw = '{not json';
    let migrationCalls = 0;
    const repository = createSnapshotRepository(createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw }), {
      migrations: {
        '0.9': (value) => {
          migrationCalls += 1;
          return value;
        },
      },
    });

    expect(repository.readRaw()).toBe(raw);
    expect(migrationCalls).toBe(0);
  });

  it('returns an old-version document verbatim without invoking its migration', () => {
    const raw = JSON.stringify({ version: '0.9' });
    let migrationCalls = 0;
    const repository = createSnapshotRepository(createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw }), {
      migrations: {
        '0.9': () => {
          migrationCalls += 1;
          return validSnapshot();
        },
      },
    });

    expect(repository.readRaw()).toBe(raw);
    expect(migrationCalls).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// write()
// ---------------------------------------------------------------------------------------------

describe('write()', () => {
  it('writes the full serialized snapshot under the snapshot key with exactly one setItem', () => {
    const storage = createSpyStorage({ [SNAPSHOT_BACKUP_STORAGE_KEY]: 'backup value' });
    const expectedRaw = serializeSnapshot(buildSnapshot(DEMO_DATA, LAST_MODIFIED));

    const outcome = createSnapshotRepository(storage).write(DEMO_DATA, LAST_MODIFIED);

    expect(outcome).toEqual({ ok: true, raw: expectedRaw });
    expect(storage.callsOf('setItem')).toEqual([
      { method: 'setItem', key: SNAPSHOT_STORAGE_KEY, value: expectedRaw, threw: false },
    ]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(expectedRaw);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('backup value');
    expect(storage.callsOf('removeItem')).toHaveLength(0);
  });

  it('stores version, lastModified and the Demo_Data flags in the written JSON (20.2)', () => {
    const storage = new MemoryStorage();
    createSnapshotRepository(storage).write(DEMO_DATA, LAST_MODIFIED);

    const parsed: unknown = JSON.parse(storage.peek(SNAPSHOT_STORAGE_KEY) ?? '');

    expect(parsed).toMatchObject({
      version: '1.0',
      lastModified: LAST_MODIFIED,
      isDemoData: true,
      settings: { isExampleTariff: true },
    });
  });

  it('replaces the previous snapshot value with the new one', () => {
    const storage = new MemoryStorage();
    const repository = createSnapshotRepository(storage);

    repository.write(DEMO_DATA, LAST_MODIFIED);
    const second = repository.write({ ...DEMO_DATA, isDemoData: false }, OTHER_MODIFIED);

    expect(second.ok).toBe(true);
    expect(storage.keys()).toEqual([SNAPSHOT_STORAGE_KEY]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(
      serializeSnapshot(buildSnapshot({ ...DEMO_DATA, isDemoData: false }, OTHER_MODIFIED))
    );
  });

  it('reports serialization failure without any setItem call', () => {
    const storage = createSpyStorage();
    const broken: PersistedData = {
      ...DEMO_DATA,
      get appliances(): PersistedData['appliances'] {
        throw new Error('cannot serialize');
      },
    };

    expect(createSnapshotRepository(storage).write(broken, LAST_MODIFIED)).toEqual({
      ok: false,
      reason: 'serialization',
    });
    expect(storage.calls).toHaveLength(0);
  });

  const quotaErrors: readonly { readonly label: string; readonly error: () => Error }[] = [
    { label: 'QuotaExceededError', error: storageError('QuotaExceededError') },
    { label: 'NS_ERROR_DOM_QUOTA_REACHED', error: storageError('NS_ERROR_DOM_QUOTA_REACHED') },
    { label: 'legacy code 22', error: storageError('Error', 22) },
    { label: 'Firefox code 1014', error: storageError('Error', 1014) },
    {
      label: 'DOMException QuotaExceededError',
      error: () => new DOMException('full', 'QuotaExceededError'),
    },
  ];

  it.each(quotaErrors)(
    'maps $label to quota and leaves the stored value unchanged',
    ({ error }) => {
      const storage = createThrowingStorage(
        { methods: ['setItem'], error },
        { [SNAPSHOT_STORAGE_KEY]: 'previous' }
      );

      expect(createSnapshotRepository(storage).write(DEMO_DATA, LAST_MODIFIED)).toEqual({
        ok: false,
        reason: 'quota',
      });
      expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe('previous');
    }
  );

  const unavailableErrors: readonly { readonly label: string; readonly error: () => Error }[] = [
    { label: 'SecurityError', error: storageError('SecurityError') },
    {
      label: 'DOMException SecurityError',
      error: () => new DOMException('denied', 'SecurityError'),
    },
    { label: 'a generic error', error: storageError('Error') },
    { label: 'an unrelated numeric code', error: storageError('Error', 23) },
  ];

  it.each(unavailableErrors)('maps $label to unavailable', ({ error }) => {
    const storage = createThrowingStorage({ methods: ['setItem'], error });

    expect(createSnapshotRepository(storage).write(DEMO_DATA, LAST_MODIFIED)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('maps thrown non-object values to unavailable', () => {
    for (const thrown of ['QuotaExceededError', 22, null, undefined]) {
      const storage: StorageLike = {
        getItem: () => null,
        setItem: () => {
          throw thrown;
        },
        removeItem: () => undefined,
      };
      const repository = createSnapshotRepository(storage);

      expect(repository.write(DEMO_DATA, LAST_MODIFIED)).toEqual({
        ok: false,
        reason: 'unavailable',
      });
      expect(repository.writeBackup('raw')).toEqual({ ok: false, reason: 'unavailable' });
    }
  });

  it('never leaves a partial snapshot: a failed write keeps the prior value byte-identical', () => {
    const prior = validRaw();
    const storage = createThrowingStorage(
      { methods: ['setItem'], error: storageError('QuotaExceededError') },
      { [SNAPSHOT_STORAGE_KEY]: prior }
    );

    createSnapshotRepository(storage).write({ ...DEMO_DATA, isDemoData: false }, OTHER_MODIFIED);

    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(prior);
    expect(storage.callsOf('setItem')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// writeBackup()
// ---------------------------------------------------------------------------------------------

describe('writeBackup()', () => {
  it('stores the raw string exactly under the backup key only', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: 'live value' });
    const raw = '  {"version": "1.0"  \n';

    expect(createSnapshotRepository(storage).writeBackup(raw)).toEqual({ ok: true, raw });
    expect(storage.callsOf('setItem')).toEqual([
      { method: 'setItem', key: SNAPSHOT_BACKUP_STORAGE_KEY, value: raw, threw: false },
    ]);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(raw);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe('live value');
  });

  it.each(['not json at all', '', '\u0000\ud83d', '{"a":'])(
    'stores non-snapshot string %j unchanged',
    (raw) => {
      const storage = new MemoryStorage();

      expect(createSnapshotRepository(storage).writeBackup(raw).ok).toBe(true);
      expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(raw);
    }
  );

  it('keeps a single slot: a second write replaces the first value', () => {
    const storage = new MemoryStorage();
    const repository = createSnapshotRepository(storage);

    repository.writeBackup('first');
    repository.writeBackup('second');

    expect(storage.keys()).toEqual([SNAPSHOT_BACKUP_STORAGE_KEY]);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('second');
  });

  it('maps quota failures to quota and keeps the previous backup', () => {
    const storage = createThrowingStorage(
      {
        methods: ['setItem'],
        keys: [SNAPSHOT_BACKUP_STORAGE_KEY],
        error: storageError('QuotaExceededError'),
      },
      { [SNAPSHOT_BACKUP_STORAGE_KEY]: 'old backup' }
    );

    expect(createSnapshotRepository(storage).writeBackup('new')).toEqual({
      ok: false,
      reason: 'quota',
    });
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('old backup');
  });

  it('maps other failures to unavailable', () => {
    const storage = createThrowingStorage({
      methods: ['setItem'],
      error: storageError('SecurityError'),
    });

    expect(createSnapshotRepository(storage).writeBackup('x')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 21.9: the backup is never deleted
// ---------------------------------------------------------------------------------------------

describe('backup slot is never deleted (21.9)', () => {
  it('exposes no readBackup or removeBackup operation', () => {
    expect(Object.keys(createSnapshotRepository(new MemoryStorage())).sort()).toEqual([
      'read',
      'readRaw',
      'write',
      'writeBackup',
    ]);
  });

  it('calls removeItem in no operation and leaves the backup in place', () => {
    const storage = createSpyStorage({ [SNAPSHOT_BACKUP_STORAGE_KEY]: 'kept backup' });
    const repository = createSnapshotRepository(storage);
    const outcomes: ReadOutcome[] = [];

    outcomes.push(repository.read());
    repository.write(DEMO_DATA, LAST_MODIFIED);
    outcomes.push(repository.read());
    repository.readRaw();
    storage.inner.setItem(SNAPSHOT_STORAGE_KEY, '{corrupt');
    outcomes.push(repository.read());
    repository.writeBackup('{corrupt');
    repository.write(DEMO_DATA, OTHER_MODIFIED);
    repository.write({ ...DEMO_DATA, isDemoData: false }, OTHER_MODIFIED);

    expect(outcomes.map((outcome) => outcome.kind)).toEqual(['empty', 'valid', 'unreadable']);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
    expect(storage.inner.has(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(true);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('{corrupt');
  });

  it('calls removeItem neither on failing storage nor on failing writes', () => {
    const throwing = createThrowingStorage();
    const failingSet = createThrowingStorage({
      methods: ['setItem'],
      error: storageError('QuotaExceededError'),
    });
    for (const storage of [throwing, failingSet]) {
      const repository = createSnapshotRepository(storage);
      repository.read();
      repository.readRaw();
      repository.write(DEMO_DATA, LAST_MODIFIED);
      repository.writeBackup('raw');
      expect(storage.callsOf('removeItem')).toHaveLength(0);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Property 34
// ---------------------------------------------------------------------------------------------

const arbLastModified: fc.Arbitrary<string> = fc
  .date({
    min: new Date('2000-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

describe('Property 34: Snapshot persistence round trip', () => {
  // Feature: plugwise, Property 34: Snapshot persistence round trip
  // **Validates: Requirements 20.4, 21.8**
  it('write then read returns a valid, deep-equal snapshot with identical raw text', () => {
    let runs = 0;
    let nonEmptyRuns = 0;
    let demoRuns = 0;
    fc.assert(
      fc.property(arbPersistedData, arbLastModified, (data, lastModified) => {
        runs += 1;
        if (data.appliances.length > 0) nonEmptyRuns += 1;
        if (data.isDemoData) demoRuns += 1;
        const context = `lastModified=${lastModified} data=${JSON.stringify(data)}`;
        const storage = new MemoryStorage();
        const repository = createSnapshotRepository(storage);
        const expectedSnapshot = buildSnapshot(data, lastModified);

        const written = repository.write(data, lastModified);
        expect(written.ok, context).toBe(true);
        const writtenRaw = written.ok ? written.raw : '';
        expect(writtenRaw, context).toBe(serializeSnapshot(expectedSnapshot));
        expect(storage.peek(SNAPSHOT_STORAGE_KEY), context).toBe(writtenRaw);

        const outcome = repository.read();
        expect(outcome.kind, context).toBe('valid');
        if (outcome.kind !== 'valid') return;

        // 20.4 / 21.8: deep-equal snapshot, same raw text, same array order.
        expect(outcome.raw, context).toBe(writtenRaw);
        expect(outcome.snapshot, context).toStrictEqual(expectedSnapshot);
        expect(outcome.snapshot.version, context).toBe('1.0');
        expect(outcome.snapshot.lastModified, context).toBe(lastModified);
        expect(outcome.snapshot.isDemoData, context).toBe(data.isDemoData);
        expect(outcome.snapshot.settings, context).toEqual(data.settings);
        expect(
          outcome.snapshot.appliances.map((appliance) => appliance.id),
          context
        ).toEqual(data.appliances.map((appliance) => appliance.id));
        expect(outcome.snapshot.appliances, context).toEqual(data.appliances);
        expect(
          outcome.snapshot.scenarios.map((scenario) => scenario.id),
          context
        ).toEqual(data.scenarios.map((scenario) => scenario.id));
        expect(
          outcome.snapshot.scenarios.map((scenario) => scenario.createdAt),
          context
        ).toEqual(data.scenarios.map((scenario) => scenario.createdAt));

        // Writing the data that was read back is byte-identical.
        const reloaded: PersistedData = {
          appliances: outcome.snapshot.appliances,
          settings: outcome.snapshot.settings,
          scenarios: outcome.snapshot.scenarios,
          isDemoData: outcome.snapshot.isDemoData,
        };
        const second = createSnapshotRepository(new MemoryStorage()).write(reloaded, lastModified);
        expect(second.ok && second.raw === writtenRaw, context).toBe(true);

        // Reading never writes: the stored value is untouched and the backup key unused.
        expect(storage.peek(SNAPSHOT_STORAGE_KEY), context).toBe(writtenRaw);
        expect(storage.has(SNAPSHOT_BACKUP_STORAGE_KEY), context).toBe(false);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(nonEmptyRuns).toBeGreaterThan(0);
    expect(demoRuns).toBeGreaterThan(0);
  });
});
