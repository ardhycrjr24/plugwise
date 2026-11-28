import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '@/app/state/app-state';
import { appReducer } from '@/app/state/app-reducer';
import { EMPTY_WORKING, createInitialState } from '@/app/state/initial-state';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import { createSnapshotRepository } from '@/repositories/snapshot-repository';
import { SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { bootstrap, type BootDeps, type BootHistory, type BootResult } from '@/services/bootstrap';
import { PROPERTY_NUM_RUNS, arbPersistedData } from '../../support/arbitraries';
import { createTestHost } from '../../support/persistence-host';
import {
  MemoryStorage,
  createSpyStorage,
  createThrowingStorage,
  type StorageLike,
  type SpyStorage,
} from '../../support/memory-storage';

const FIXED_NOW = '2025-03-04T05:06:07.000Z';
const STORED_MODIFIED = '2025-01-15T10:30:00.000Z';
const MIN_RUNS = 100;

const fixedClock = (): Date => new Date(FIXED_NOW);
const newId = (): string => 'unused-id';

function deps(storage: StorageLike | null, extra: Partial<BootDeps> = {}): BootDeps {
  return { storage, clock: fixedClock, newId, host: createTestHost(), ...extra };
}

function demoSnapshotRaw(lastModified: string): string {
  return serializeSnapshot(buildSnapshot(DEMO_DATA, lastModified));
}

function customData(): PersistedData {
  return {
    appliances: [
      {
        id: 'a-1',
        name: 'Fan',
        category: 'Cooling',
        powerWatts: 40,
        hoursPerDay: 5,
        daysPerPeriod: 20,
        quantity: 2,
      },
    ],
    settings: {
      tariffPerKwh: 1800,
      currency: 'IDR',
      billingPeriodDays: 30,
      isExampleTariff: false,
    },
    scenarios: [
      {
        id: 's-1',
        name: 'Less fan',
        description: '',
        applianceOverrides: { 'a-1': { hoursPerDay: 2 } },
        createdAt: '2025-01-10T00:00:00.000Z',
      },
    ],
    isDemoData: false,
  };
}

function appliance(index: number): Appliance {
  return {
    id: `app-${index}`,
    name: `Appliance ${index}`,
    category: 'Other',
    powerWatts: 10,
    hoursPerDay: 1,
    daysPerPeriod: 1,
    quantity: 1,
  };
}

function scenario(index: number): Scenario {
  return {
    id: `scn-${index}`,
    name: `Scenario ${index}`,
    description: '',
    applianceOverrides: {},
    createdAt: '2025-01-10T00:00:00.000Z',
  };
}

function rawOf(data: PersistedData): string {
  return serializeSnapshot(buildSnapshot(data, STORED_MODIFIED));
}

function withExtraKey(): string {
  return JSON.stringify({ ...JSON.parse(rawOf(DEMO_DATA)), unexpected: true });
}

/** Inserts the key textually because `JSON.stringify` of an object literal would set a prototype. */
function withRawKey(key: string): string {
  const raw = rawOf(DEMO_DATA);
  return `{"${key}":{},${raw.slice(raw.indexOf('{') + 1)}`;
}

function withoutVersion(): string {
  const { version: _version, ...rest } = JSON.parse(rawOf(DEMO_DATA)) as Record<string, unknown>;
  void _version;
  return JSON.stringify(rest);
}

const UNREADABLE_CASES: ReadonlyArray<readonly [string, string]> = [
  ['an empty string (21.3a)', ''],
  ['text that is not JSON (21.3a)', '{not json'],
  ['JSON null', 'null'],
  [
    'a field that fails validation (21.3b)',
    JSON.stringify({
      ...JSON.parse(rawOf(DEMO_DATA)),
      appliances: [{ ...appliance(1), powerWatts: 0 }],
    }),
  ],
  ['a missing schema version (21.3c)', withoutVersion()],
  [
    'a newer schema version (21.3d)',
    JSON.stringify({ ...JSON.parse(rawOf(DEMO_DATA)), version: '2.0' }),
  ],
  [
    'an older version without a migration (21.3d)',
    JSON.stringify({ ...JSON.parse(rawOf(DEMO_DATA)), version: '0.9' }),
  ],
  ['an unknown key (DP-17)', withExtraKey()],
  ['a top-level __proto__ key (23.8)', withRawKey('__proto__')],
  ['a top-level constructor key (23.8)', withRawKey('constructor')],
  [
    'a nested prototype key inside an Appliance (23.8)',
    rawOf(DEMO_DATA).replace('"name"', '"prototype":{},"name"'),
  ],
  [
    'more than 200 Appliances (DP-17)',
    rawOf({ ...DEMO_DATA, appliances: Array.from({ length: 201 }, (_, i) => appliance(i)) }),
  ],
  [
    'more than 50 Scenarios (DP-17)',
    rawOf({ ...DEMO_DATA, scenarios: Array.from({ length: 51 }, (_, i) => scenario(i)) }),
  ],
  [
    'duplicate Appliance ids (DP-17)',
    rawOf({ ...DEMO_DATA, appliances: [appliance(1), appliance(1)] }),
  ],
  [
    'duplicate Scenario ids (DP-17)',
    rawOf({ ...DEMO_DATA, scenarios: [scenario(1), scenario(1)] }),
  ],
];

function expectReady(result: BootResult): Extract<BootResult, { kind: 'ready' }> {
  if (result.kind !== 'ready') throw new Error(`expected ready, got ${result.kind}`);
  return result;
}

function successfulCalls(storage: SpyStorage, method: 'setItem' | 'removeItem') {
  return storage.callsOf(method).filter((call) => !call.threw);
}

class FakeHistory implements BootHistory {
  readonly entries: string[] = ['http://localhost/'];
  readonly replaceCalls: Array<{ data: unknown; unused: string; url: string }> = [];
  constructor(public state: unknown = { marker: 1 }) {}
  get length(): number {
    return this.entries.length;
  }
  replaceState(data: unknown, unused: string, url?: string | URL | null): void {
    this.replaceCalls.push({ data, unused, url: String(url) });
    this.state = data;
  }
}

describe('bootstrap: empty storage (21.2, DP-14)', () => {
  it('loads Demo_Data, writes the Demo_Data snapshot immediately and shows no notice', () => {
    const storage = createSpyStorage();
    const result = expectReady(bootstrap(deps(storage)));

    expect(result.state.data).toEqual(DEMO_DATA);
    expect(result.state.data.isDemoData).toBe(true);
    expect(result.state.data.settings.isExampleTariff).toBe(true);
    expect(result.notices).toEqual([]);
    expect(result.controller).not.toBeNull();
    expect(result.persistenceStatus).toBe('ok');
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(demoSnapshotRaw(FIXED_NOW));
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBeNull();
    expect(storage.callsOf('removeItem')).toEqual([]);
  });

  it('reports status failing, not unavailable, when the immediate Demo_Data write fails (design 7.6)', () => {
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const result = expectReady(bootstrap(deps(storage)));
    expect(result.state.data).toEqual(DEMO_DATA);
    // Changed from `['storageUnavailable']`: storage was readable, so that notice would be false.
    expect(result.notices).toEqual([]);
    expect(result.persistenceStatus).toBe('failing');
    expect(storage.inner.has(SNAPSHOT_STORAGE_KEY)).toBe(false);
    // Readable storage still gets a controller, starting as failing so a later change retries.
    expect(result.controller?.getState()).toEqual({ status: 'failing', conflict: null });
  });
  it('returns a controller for a valid stored snapshot that starts ok', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawOf(customData()) });
    const result = expectReady(bootstrap(deps(storage)));
    expect(result.controller?.getState()).toEqual({ status: 'ok', conflict: null });
  });
});

describe('bootstrap: valid snapshot (21.8)', () => {
  it('loads the stored values, no Demo_Data, no notice, and writes nothing', () => {
    const data = customData();
    const raw = rawOf(data);
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    const result = expectReady(bootstrap(deps(storage)));

    expect(result.state.data).toEqual(data);
    expect(result.state.data.isDemoData).toBe(false);
    expect(result.notices).toEqual([]);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
  });

  it('loads a stored Demo_Data snapshot as it is', () => {
    const raw = demoSnapshotRaw(STORED_MODIFIED);
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    const result = expectReady(bootstrap(deps(storage)));
    expect(result.state.data).toEqual(DEMO_DATA);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
  });
});

describe.each(UNREADABLE_CASES)('bootstrap: unreadable value with %s', (_label, raw) => {
  it('backs up the raw string verbatim, then loads Demo_Data and writes the DP-14 snapshot', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    const result = expectReady(bootstrap(deps(storage)));

    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(raw);
    expect(result.state.data).toEqual(DEMO_DATA);
    expect(result.notices).toEqual(['unreadableDataBackedUp']);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(demoSnapshotRaw(FIXED_NOW));

    const writes = storage.callsOf('setItem').map((call) => call.key);
    expect(writes).toEqual([SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY]);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });

  it('keeps the backup and reports failing when only the Demo_Data write fails (design 7.6)', () => {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: raw }
    );
    const result = expectReady(bootstrap(deps(storage)));
    expect(storage.inner.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(raw);
    expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
    expect(result.notices).toEqual(['unreadableDataBackedUp']);
    expect(result.persistenceStatus).toBe('failing');
  });
  it('on backup failure returns recovery and writes nothing to either key', () => {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: raw }
    );
    const result = bootstrap(deps(storage));

    expect(result).toEqual({ kind: 'recovery', reason: 'backupFailed' });
    expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
    expect(storage.inner.has(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(false);
    expect(successfulCalls(storage, 'setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    // The only write attempt is the backup, and it comes before any write to the main key.
    expect(storage.callsOf('setItem').map((call) => [call.key, call.threw])).toEqual([
      [SNAPSHOT_BACKUP_STORAGE_KEY, true],
    ]);
  });
});

describe('bootstrap: backup failure and retry (21.6, 37.13a)', () => {
  const RAW = '{corrupt';

  it('returns no state and no controller', () => {
    const storage = createThrowingStorage(
      { methods: ['setItem'] },
      { [SNAPSHOT_STORAGE_KEY]: RAW }
    );
    const result = bootstrap(deps(storage));
    expect(result).toStrictEqual({ kind: 'recovery', reason: 'backupFailed' });
    expect('state' in result).toBe(false);
    expect('controller' in result).toBe(false);
    expect('persistenceStatus' in result).toBe(false);
  });

  it('treats a quota failure of the backup write the same way', () => {
    const quota = (): Error => {
      const error = new Error('quota');
      error.name = 'QuotaExceededError';
      return error;
    };
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY], error: quota },
      { [SNAPSHOT_STORAGE_KEY]: RAW }
    );
    expect(bootstrap(deps(storage))).toEqual({ kind: 'recovery', reason: 'backupFailed' });
    expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(RAW);
    expect(successfulCalls(storage, 'setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });

  it('leaves an existing older backup untouched', () => {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: RAW, [SNAPSHOT_BACKUP_STORAGE_KEY]: 'older backup' }
    );
    expect(bootstrap(deps(storage)).kind).toBe('recovery');
    expect(storage.inner.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('older backup');
  });

  it('retries the backup on a second bootstrap against the same storage', () => {
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: RAW }
    );
    expect(bootstrap(deps(storage)).kind).toBe('recovery');
    expect(storage.callsOf('setItem')).toHaveLength(1);

    storage.failOn = { methods: ['setItem'], keys: [SNAPSHOT_BACKUP_STORAGE_KEY] };
    expect(bootstrap(deps(storage)).kind).toBe('recovery');
    expect(storage.callsOf('setItem')).toHaveLength(2);
    expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(RAW);

    storage.failOn = null;
    const result = expectReady(bootstrap(deps(storage)));
    expect(storage.inner.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(RAW);
    expect(result.state.data).toEqual(DEMO_DATA);
    expect(result.notices).toEqual(['unreadableDataBackedUp']);
  });

  it('does not read or change the URL hash on the recovery path', () => {
    const history = new FakeHistory();
    const storage = createThrowingStorage(
      { methods: ['setItem'] },
      { [SNAPSHOT_STORAGE_KEY]: RAW }
    );
    bootstrap(deps(storage, { history, location: { hash: '' } }));
    expect(history.replaceCalls).toEqual([]);
  });
});

describe('bootstrap: unavailable storage (21.7)', () => {
  it('starts with in-memory Demo_Data, the 20.5 notice, no writes and no recovery', () => {
    const storage = createThrowingStorage();
    const result = expectReady(bootstrap(deps(storage)));

    expect(result.state.data).toEqual(DEMO_DATA);
    expect(result.notices).toEqual(['storageUnavailable']);
    expect(result.controller).toBeNull();
    expect(result.persistenceStatus).toBe('unavailable');
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });

  it('treats a missing storage object the same way', () => {
    const result = expectReady(bootstrap(deps(null)));
    expect(result.state.data).toEqual(DEMO_DATA);
    expect(result.notices).toEqual(['storageUnavailable']);
  });

  it('never treats a failed read as empty storage', () => {
    const storage = createThrowingStorage(
      { methods: ['getItem'] },
      { [SNAPSHOT_STORAGE_KEY]: rawOf(customData()) }
    );
    const result = expectReady(bootstrap(deps(storage)));
    expect(result.notices).toEqual(['storageUnavailable']);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(rawOf(customData()));
  });
});

describe('bootstrap: initial state', () => {
  it('equals createInitialState and shares its EMPTY_WORKING object', () => {
    const result = expectReady(bootstrap(deps(new MemoryStorage())));
    const state: AppState = result.state;
    expect(state).toEqual(createInitialState(DEMO_DATA));
    expect(state.working).toBe(EMPTY_WORKING);
    expect(state.working).toBe(createInitialState(DEMO_DATA).working);
    expect(state).toMatchObject({
      dataOrigin: 'startup',
      dataGeneration: 0,
      persistence: 'normal',
    });
  });
  it('uses the same shared working value for stored and unavailable-storage starts', () => {
    const stored = expectReady(
      bootstrap(deps(createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawOf(customData()) })))
    );
    const unavailable = expectReady(bootstrap(deps(createThrowingStorage())));
    expect(stored.state.working).toBe(EMPTY_WORKING);
    expect(unavailable.state.working).toBe(EMPTY_WORKING);
  });
  it('makes the reducer behave identically for a bootstrap state and createInitialState', () => {
    const booted = expectReady(bootstrap(deps(new MemoryStorage()))).state;
    const created = createInitialState(DEMO_DATA);
    const actions: Parameters<typeof appReducer>[1][] = [
      { type: 'workingCleared' },
      { type: 'workingReset' },
      { type: 'workingExclusionSet', applianceId: DEMO_DATA.appliances[0]!.id, isExcluded: true },
    ];
    for (const action of actions) {
      expect(appReducer(booted, action)).toEqual(appReducer(created, action));
    }
    // Once local, clearing an already-empty working value is a no-op for both (identity check).
    const local = appReducer(booted, { type: 'workingCleared' });
    expect(appReducer(local, { type: 'workingCleared' })).toBe(local);
    expect(local.working).toBe(EMPTY_WORKING);
  });
  it('builds the state from a stored snapshot without its version or lastModified', () => {
    const data = customData();
    const storage = new MemoryStorage({ [SNAPSHOT_STORAGE_KEY]: rawOf(data) });
    const result = expectReady(bootstrap(deps(storage)));
    expect(Object.keys(result.state.data).sort()).toEqual(
      ['appliances', 'isDemoData', 'scenarios', 'settings'].sort()
    );
    expect(result.state).toEqual(createInitialState(data));
  });

  it('writes a Demo_Data snapshot that the repository reads back as valid', () => {
    const storage = new MemoryStorage({ [SNAPSHOT_STORAGE_KEY]: 'garbage' });
    bootstrap(deps(storage));
    const outcome = createSnapshotRepository(storage).read();
    expect(outcome.kind).toBe('valid');
    if (outcome.kind === 'valid') expect(outcome.snapshot.lastModified).toBe(FIXED_NOW);
  });
});

describe('bootstrap: hash redirect (27.8)', () => {
  it.each(['', '#', '#/'])('replaces the hash %j with #/dashboard without a new entry', (hash) => {
    const history = new FakeHistory({ marker: 7 });
    const lengthBefore = history.length;
    bootstrap(deps(new MemoryStorage(), { history, location: { hash } }));

    expect(history.replaceCalls).toEqual([{ data: { marker: 7 }, unused: '', url: '#/dashboard' }]);
    expect(history.length).toBe(lengthBefore);
  });

  it.each(['#/dashboard', '#/appliances', '#/unknown', '#/dashboard/'])(
    'leaves the hash %j alone',
    (hash) => {
      const history = new FakeHistory();
      bootstrap(deps(new MemoryStorage(), { history, location: { hash } }));
      expect(history.replaceCalls).toEqual([]);
    }
  );

  it('redirects on every ready path', () => {
    const valid = new MemoryStorage({ [SNAPSHOT_STORAGE_KEY]: rawOf(customData()) });
    const unreadable = new MemoryStorage({ [SNAPSHOT_STORAGE_KEY]: 'garbage' });
    for (const storage of [valid, unreadable, createThrowingStorage(), null]) {
      const history = new FakeHistory();
      bootstrap(deps(storage, { history, location: { hash: '#' } }));
      expect(history.replaceCalls).toHaveLength(1);
    }
  });

  it('does nothing when no location or history is injected', () => {
    expect(() => bootstrap(deps(new MemoryStorage()))).not.toThrow();
  });
});

describe('bootstrap: no code path removes data (21.9)', () => {
  it('never calls removeItem on any path', () => {
    const storages = [
      createSpyStorage(),
      createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawOf(customData()) }),
      createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: 'garbage' }),
      createSpyStorage({
        [SNAPSHOT_STORAGE_KEY]: 'garbage',
        [SNAPSHOT_BACKUP_STORAGE_KEY]: 'old backup',
      }),
      createThrowingStorage(),
      createThrowingStorage({ methods: ['setItem'] }, { [SNAPSHOT_STORAGE_KEY]: 'garbage' }),
    ];
    for (const storage of storages) {
      bootstrap(deps(storage));
      expect(storage.callsOf('removeItem')).toEqual([]);
    }
  });

  it('overwrites an older backup only with a later unreadable value', () => {
    const storage = new MemoryStorage({
      [SNAPSHOT_STORAGE_KEY]: 'second corrupt value',
      [SNAPSHOT_BACKUP_STORAGE_KEY]: 'first corrupt value',
    });
    bootstrap(deps(storage));
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('second corrupt value');

    const valid = new MemoryStorage({
      [SNAPSHOT_STORAGE_KEY]: rawOf(customData()),
      [SNAPSHOT_BACKUP_STORAGE_KEY]: 'first corrupt value',
    });
    bootstrap(deps(valid));
    expect(valid.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe('first corrupt value');
  });
});

describe('bootstrap properties', () => {
  const quotaError = (): Error => {
    const error = new Error('quota');
    error.name = 'QuotaExceededError';
    return error;
  };

  const isUnreadable = (raw: string): boolean =>
    createSnapshotRepository(new MemoryStorage({ [SNAPSHOT_STORAGE_KEY]: raw })).read().kind ===
    'unreadable';

  /** A valid snapshot of generated data, used as the base for structural damage. */
  const arbValidRaw: fc.Arbitrary<string> = arbPersistedData.map(rawOf);

  const arbUnreadable: fc.Arbitrary<string> = fc
    .oneof(
      // arbitrary strings and arbitrary JSON documents
      fc.string(),
      fc.json(),
      // the fixed conditions of the unit tests (limits, duplicates, forbidden and unknown keys)
      fc.constantFrom(...UNREADABLE_CASES.map(([, raw]) => raw)),
      // corrupt JSON: a valid snapshot cut short or with trailing text
      fc
        .tuple(arbValidRaw, fc.nat())
        .map(([raw, cut]) => raw.slice(0, cut % Math.max(raw.length - 1, 1))),
      fc.tuple(arbValidRaw, fc.string({ minLength: 1 })).map(([raw, text]) => `${raw}${text}`),
      // wrong version
      fc
        .tuple(arbValidRaw, fc.oneof(fc.string(), fc.constantFrom('0.9', '2.0', '1.1', '0')))
        .map(([raw, version]) => JSON.stringify({ ...JSON.parse(raw), version })),
      // structurally invalid, unknown key or forbidden key on generated data
      fc
        .tuple(arbValidRaw, fc.constantFrom('unexpected', 'extra', '__proto__', 'constructor'))
        .map(([raw, key]) => `{"${key}":1,${raw.slice(raw.indexOf('{') + 1)}`),
      arbValidRaw.map((raw) => JSON.stringify({ ...JSON.parse(raw), appliances: 'not a list' })),
      // duplicate ids
      arbPersistedData
        .filter((data) => data.appliances.length > 0)
        .map((data) => rawOf({ ...data, appliances: [data.appliances[0]!, ...data.appliances] }))
    )
    .filter(isUnreadable);

  // Feature: plugwise, Property 36: Unreadable stored values are backed up verbatim
  // **Validates: Requirements 21.3, 21.4, 21.6, 21.9**
  it('Property 36: unreadable stored values are backed up verbatim', () => {
    let runs = 0;
    let assertionRuns = 0;
    fc.assert(
      fc.property(
        arbUnreadable,
        fc.option(fc.string(), { nil: null }),
        fc.boolean(),
        fc.boolean(),
        (raw, previousBackup, isQuota, failsOnlyBackupKey) => {
          runs += 1;
          const initial: Record<string, string> = { [SNAPSHOT_STORAGE_KEY]: raw };
          if (previousBackup !== null) initial[SNAPSHOT_BACKUP_STORAGE_KEY] = previousBackup;

          // Backup-success branch
          const okStorage = createSpyStorage(initial);
          const ready = expectReady(bootstrap(deps(okStorage)));
          expect(okStorage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(raw);
          expect(ready.state.data).toEqual(DEMO_DATA);
          expect(ready.state).toEqual(createInitialState(DEMO_DATA));
          expect(ready.notices).toEqual(['unreadableDataBackedUp']);
          expect(ready.persistenceStatus).toBe('ok');
          expect(ready.controller).not.toBeNull();
          // Backup first, then the DP-14 snapshot; nothing else is written or removed.
          const okWrites = okStorage.callsOf('setItem');
          expect(okWrites.map((call) => call.key)).toEqual([
            SNAPSHOT_BACKUP_STORAGE_KEY,
            SNAPSHOT_STORAGE_KEY,
          ]);
          expect(okWrites[0]?.value).toBe(raw);
          expect(okStorage.peek(SNAPSHOT_STORAGE_KEY)).toBe(demoSnapshotRaw(FIXED_NOW));
          expect(okStorage.callsOf('removeItem')).toEqual([]);

          // Backup-failure branch
          const failStorage = createThrowingStorage(
            {
              methods: ['setItem'],
              ...(failsOnlyBackupKey ? { keys: [SNAPSHOT_BACKUP_STORAGE_KEY] } : {}),
              ...(isQuota ? { error: quotaError } : {}),
            },
            initial
          );
          const result = bootstrap(deps(failStorage));
          expect(result).toStrictEqual({ kind: 'recovery', reason: 'backupFailed' });
          expect(failStorage.inner.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
          expect(failStorage.inner.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(previousBackup);
          expect(successfulCalls(failStorage, 'setItem')).toEqual([]);
          expect(failStorage.callsOf('removeItem')).toEqual([]);
          expect(failStorage.callsOf('setItem').map((call) => call.key)).toEqual([
            SNAPSHOT_BACKUP_STORAGE_KEY,
          ]);
          assertionRuns += 1;
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(PROPERTY_NUM_RUNS).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(assertionRuns).toBe(runs);
  });
});

describe('bootstrap: unreadable conditions and the backup path (21.3, 21.5)', () => {
  it('rejects a version without a migration through the production empty registry', () => {
    const raw = JSON.stringify({ ...JSON.parse(rawOf(DEMO_DATA)), version: '0.9' });
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: raw });
    expect(expectReady(bootstrap(deps(storage))).notices).toEqual(['unreadableDataBackedUp']);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(raw);
  });

  it('writes the backup before the Demo_Data snapshot even when both writes are recorded', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: 'garbage' });
    bootstrap(deps(storage));
    const keys = storage.calls.filter((call) => call.method === 'setItem').map((call) => call.key);
    expect(keys).toEqual([SNAPSHOT_BACKUP_STORAGE_KEY, SNAPSHOT_STORAGE_KEY]);
  });
});

describe('bootstrap: persistence after the backup path (37.13c)', () => {
  const RAW = '{corrupt';

  it('keeps the backup and stores Demo_Data that a second bootstrap reads back as valid', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: RAW });
    const first = expectReady(bootstrap(deps(storage)));
    expect(first.notices).toEqual(['unreadableDataBackedUp']);

    const reread = createSnapshotRepository(storage).read();
    expect(reread.kind).toBe('valid');

    storage.clearCalls();
    const second = expectReady(bootstrap(deps(storage)));
    expect(second.state.data).toEqual(first.state.data);
    expect(second.notices).toEqual([]);
    expect(storage.callsOf('setItem')).toEqual([]);
    expect(storage.callsOf('removeItem')).toEqual([]);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(RAW);
  });

  it('persists a later SnapshotRepository.write, loads it on the next bootstrap, leaves the backup', () => {
    const storage = createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: RAW });
    bootstrap(deps(storage));

    const changed = customData();
    const outcome = createSnapshotRepository(storage).write(changed, STORED_MODIFIED);
    expect(outcome.ok).toBe(true);

    const next = expectReady(bootstrap(deps(storage)));
    expect(next.state.data).toEqual(changed);
    expect(next.notices).toEqual([]);
    expect(storage.peek(SNAPSHOT_BACKUP_STORAGE_KEY)).toBe(RAW);
    expect(storage.callsForKey(SNAPSHOT_BACKUP_STORAGE_KEY).map((call) => call.method)).toEqual([
      'setItem',
    ]);
    expect(storage.callsOf('removeItem')).toEqual([]);
  });
});

describe('bootstrap: retry of a failed initial Demo_Data write (task 18.1 regression)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function failingBoot() {
    vi.useFakeTimers();
    const storage = createThrowingStorage({ methods: ['setItem'] });
    const result = expectReady(bootstrap(deps(storage)));
    const controller = result.controller;
    if (controller === null) throw new Error('expected a controller');
    return { storage, controller };
  }

  function mainWrites(storage: SpyStorage): number {
    return storage
      .callsOf('setItem')
      .filter((call) => call.key === SNAPSHOT_STORAGE_KEY && !call.threw).length;
  }

  it('(a) starts failing with no timers, then flush writes Demo_Data once and clears pending', () => {
    const { storage, controller } = failingBoot();
    expect(controller.getState()).toEqual({ status: 'failing', conflict: null });
    expect(vi.getTimerCount()).toBe(0);

    storage.failOn = null;
    controller.flush();
    expect(controller.getState()).toEqual({ status: 'ok', conflict: null });
    const read = createSnapshotRepository(storage).read();
    if (read.kind !== 'valid') throw new Error('expected a valid snapshot');
    const { appliances, settings, scenarios, isDemoData } = read.snapshot;
    expect({ appliances, settings, scenarios, isDemoData }).toEqual(DEMO_DATA);
    expect(read.snapshot.lastModified).toBe(FIXED_NOW);

    const writesAfterFirst = mainWrites(storage);
    controller.flush();
    expect(mainWrites(storage)).toBe(writesAfterFirst);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('(b) keeps failing and keeps pending when the retry fails again', () => {
    const { storage, controller } = failingBoot();
    controller.flush();
    expect(controller.getState()).toEqual({ status: 'failing', conflict: null });
    expect(storage.inner.has(SNAPSHOT_STORAGE_KEY)).toBe(false);

    storage.failOn = null;
    controller.flush();
    expect(controller.getState()).toEqual({ status: 'ok', conflict: null });
    expect(storage.inner.has(SNAPSHOT_STORAGE_KEY)).toBe(true);
  });

  it('(c) schedule replaces the initial pending Demo_Data with the newest data', () => {
    const { storage, controller } = failingBoot();
    const changed = customData();
    controller.schedule(changed);
    storage.failOn = null;
    controller.flush();

    const read = createSnapshotRepository(storage).read();
    if (read.kind !== 'valid') throw new Error('expected a valid snapshot');
    const { appliances, settings, scenarios, isDemoData } = read.snapshot;
    expect({ appliances, settings, scenarios, isDemoData }).toEqual(changed);
  });

  it('(d) pagehide flushes the initial pending data', () => {
    const { storage, controller } = failingBoot();
    const target = Object.assign(new EventTarget(), { document: new EventTarget() });
    const detach = controller.attachWindowListeners(target as unknown as Window);
    storage.failOn = null;
    target.dispatchEvent(new Event('pagehide'));
    expect(controller.getState()).toEqual({ status: 'ok', conflict: null });
    expect(storage.inner.has(SNAPSHOT_STORAGE_KEY)).toBe(true);
    detach();
  });

  it('(e) unavailable storage has no controller and backup failure is still recovery', () => {
    const unavailable = expectReady(bootstrap(deps(createThrowingStorage())));
    expect(unavailable.controller).toBeNull();

    const storage = createThrowingStorage(
      { methods: ['setItem'] },
      { [SNAPSHOT_STORAGE_KEY]: '{corrupt' }
    );
    expect(bootstrap(deps(storage))).toEqual({ kind: 'recovery', reason: 'backupFailed' });
  });

  it('retries the Demo_Data write after a successful backup that was followed by a failed write', () => {
    vi.useFakeTimers();
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: [SNAPSHOT_STORAGE_KEY] },
      { [SNAPSHOT_STORAGE_KEY]: '{corrupt' }
    );
    const result = expectReady(bootstrap(deps(storage)));
    expect(result.persistenceStatus).toBe('failing');
    expect(vi.getTimerCount()).toBe(0);
    storage.failOn = null;
    result.controller?.flush();
    expect(result.controller?.getState()).toEqual({ status: 'ok', conflict: null });
    expect(createSnapshotRepository(storage).read().kind).toBe('valid');
  });
});
