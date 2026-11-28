/**
 * Tests of `validateExportDocument` (import mode) and `validateSnapshot` (loader mode), plus the
 * import/export Properties 37–40 (Task 14.2; requirements 20.2, 21.1, 22.4, 22.5, 23.1–23.17,
 * 24.2, 25.1–25.3, 32.4, 39.1; design §3.5, §7.4, §7.7, §7.8).
 *
 * Owner decisions pinned here (each has a test whose name starts with "decision N"):
 * 1 forbidden-key scan before the version check; 2 scan in both modes; 3 `ValidationResult` keyed
 * by path; 4 first message wins on a shared path; 6 `lastModified` is an ISO string; 7 scenario
 * errors use the index path; 8 unknown Appliance keys are rejected; 9 `{}` override allowed;
 * 10 loader keeps orphans but validates their values, import rejects them; 11 invalid
 * `billingPeriodDays` still reports the settings error and 366 bounds the other checks.
 * (Decision 5: the domain has no `parseSnapshot`; nothing here requires one.)
 *
 * The invalid-JSON error of 23.2 belongs to the import service (a later task). In Property 40 the
 * domain-level counterpart is the top-level non-object case, which reports only the `$` error.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { PersistedData } from '@/domain/models/data-set';
import { buildExportFile, serializeExportFile } from '@/domain/serialization/export-file';
import { validateExportDocument, validateSnapshot } from '@/domain/validation/data-set';
import type { ValidationResult } from '@/domain/models/validation-result';
import { arbPersistedData, PROPERTY_NUM_RUNS } from '../../support/arbitraries';

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

type StampKey = 'exportedAt' | 'lastModified';
type Doc = Record<string, unknown>;
type Path = readonly string[];

interface Mode {
  readonly name: 'import' | 'snapshot';
  readonly validate: (input: unknown) => ValidationResult<PersistedData>;
  readonly stamp: StampKey;
}

const IMPORT_MODE: Mode = { name: 'import', validate: validateExportDocument, stamp: 'exportedAt' };
const SNAPSHOT_MODE: Mode = { name: 'snapshot', validate: validateSnapshot, stamp: 'lastModified' };
const MODES: readonly Mode[] = [IMPORT_MODE, SNAPSHOT_MODE];

const STAMP = '2026-01-05T10:00:00.000Z';
const EXPORTED_AT = '2026-02-03T04:05:06.000Z';
const MIN_RUNS = 100;
const FORBIDDEN = ['__proto__', 'constructor', 'prototype'] as const;
const VERSION_MESSAGE = 'Version must be "1.0".';
const FORBIDDEN_MESSAGE = 'This key is not allowed anywhere in the data.';
const ORPHAN_MESSAGE = 'No appliance in the file has this id.';

function isRecord(value: unknown): value is Doc {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isContainer(value: unknown): value is Doc {
  return typeof value === 'object' && value !== null;
}

function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Deep copy through JSON; the document fixtures are plain JSON values. */
function cloneDoc(value: unknown): Doc {
  const copy: unknown = JSON.parse(JSON.stringify(value));
  if (!isRecord(copy)) {
    throw new Error('Expected a JSON object');
  }
  return copy;
}

/** A fresh valid document; the appliance `a2` is not referenced by any override. */
function makeDocument(stamp: StampKey = 'exportedAt'): Doc {
  return {
    version: '1.0',
    [stamp]: STAMP,
    appliances: [
      {
        id: 'a1',
        name: 'AC',
        category: 'Cooling',
        powerWatts: 500,
        hoursPerDay: 8,
        daysPerPeriod: 30,
        quantity: 1,
        description: 'Bedroom',
      },
      {
        id: 'a2',
        name: 'Laptop',
        category: 'Computing',
        powerWatts: 65,
        hoursPerDay: 8,
        daysPerPeriod: 30,
        quantity: 1,
      },
      {
        id: 'a3',
        name: 'Lamp',
        category: 'Lighting',
        powerWatts: 10,
        hoursPerDay: 10,
        daysPerPeriod: 20,
        quantity: 2,
      },
    ],
    settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: true },
    scenarios: [
      {
        id: 's1',
        name: 'Less AC',
        description: 'Six hours',
        applianceOverrides: { a1: { hoursPerDay: 6, isExcluded: false } },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 's2',
        name: 'Empty',
        description: '',
        applianceOverrides: {},
        createdAt: '2026-01-02T00:00:00+07:00',
      },
    ],
    isDemoData: false,
  };
}

/** Expected value of `makeDocument()`, written out separately as the oracle. */
const EXPECTED_DATA: PersistedData = {
  appliances: [
    {
      id: 'a1',
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
      description: 'Bedroom',
    },
    {
      id: 'a2',
      name: 'Laptop',
      category: 'Computing',
      powerWatts: 65,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    },
    {
      id: 'a3',
      name: 'Lamp',
      category: 'Lighting',
      powerWatts: 10,
      hoursPerDay: 10,
      daysPerPeriod: 20,
      quantity: 2,
    },
  ],
  settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: true },
  scenarios: [
    {
      id: 's1',
      name: 'Less AC',
      description: 'Six hours',
      applianceOverrides: { a1: { hoursPerDay: 6, isExcluded: false } },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 's2',
      name: 'Empty',
      description: '',
      applianceOverrides: {},
      createdAt: '2026-01-02T00:00:00+07:00',
    },
  ],
  isDemoData: false,
};

/** The container that holds the last segment of `path`; throws when the fixture lacks it. */
function parentOf(root: Doc, path: Path): Doc {
  let node: unknown = root;
  for (const segment of path.slice(0, -1)) {
    node = isContainer(node) ? node[segment] : undefined;
  }
  if (!isContainer(node)) {
    throw new Error(`No container at ${path.join('/')}`);
  }
  return node;
}

function lastSegment(path: Path): string {
  const segment = path[path.length - 1];
  if (segment === undefined) {
    throw new Error('Empty path');
  }
  return segment;
}

/** Defines an own property, so a key such as `__proto__` stays an ordinary key. */
function setAt(root: Doc, path: Path, value: unknown): void {
  Object.defineProperty(parentOf(root, path), lastSegment(path), {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function removeAt(root: Doc, path: Path): void {
  Reflect.deleteProperty(parentOf(root, path), lastSegment(path));
}

/** Independent version of the error path format: digits become `[n]`, the rest is dot-joined. */
function toErrorPath(path: Path): string {
  return path.reduce(
    (text, segment) =>
      /^\d+$/.test(segment) ? `${text}[${segment}]` : text === '' ? segment : `${text}.${segment}`,
    ''
  );
}

function withValue(doc: Doc, path: Path, value: unknown): Doc {
  const copy = cloneDoc(doc);
  setAt(copy, path, value);
  return copy;
}

function without(doc: Doc, path: Path): Doc {
  const copy = cloneDoc(doc);
  removeAt(copy, path);
  return copy;
}

function errorsOf(mode: Mode, input: unknown): Readonly<Record<string, string>> {
  const result = mode.validate(input);
  expect(result.isValid).toBe(false);
  expect('value' in result).toBe(false);
  return result.errors;
}

/** Asserts that exactly one error exists, at `path`, and returns its message. */
function onlyError(mode: Mode, input: unknown, path: string): string {
  const errors = errorsOf(mode, input);
  expect(Object.keys(errors)).toEqual([path]);
  return errors[path] ?? '';
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((child: unknown) => deepFreeze(child));
    Object.freeze(value);
  }
  return value;
}

interface WalkedValue {
  readonly path: string;
  readonly parent: Doc;
  readonly key: string;
  readonly value: unknown;
}

interface WalkedObject {
  readonly path: string;
  readonly node: Doc;
}

/** Iterative walk of a JSON document: every leaf and every non-array object, with its error path. */
function walkDocument(root: Doc): { leaves: WalkedValue[]; objects: WalkedObject[] } {
  const leaves: WalkedValue[] = [];
  const objects: WalkedObject[] = [];
  const stack: { path: string; node: Doc }[] = [{ path: '', node: root }];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) {
      break;
    }
    if (!isList(current.node)) {
      objects.push({ path: current.path, node: current.node });
    }
    for (const key of Object.keys(current.node)) {
      const value: unknown = current.node[key];
      const path = isList(current.node)
        ? `${current.path}[${key}]`
        : current.path === ''
          ? key
          : `${current.path}.${key}`;
      if (isContainer(value)) {
        stack.push({ path, node: value });
      } else {
        leaves.push({ path, parent: current.node, key, value });
      }
    }
  }
  return { leaves, objects };
}

/** Builds `count` levels of nesting without recursion. */
function deepObject(count: number, innermost: unknown): unknown {
  let node: unknown = innermost;
  for (let level = 0; level < count; level += 1) {
    node = { a: node };
  }
  return node;
}

function deepArray(count: number, innermost: unknown): unknown {
  let node: unknown = innermost;
  for (let level = 0; level < count; level += 1) {
    node = [node];
  }
  return node;
}

function applianceRecord(index: number): Doc {
  return {
    id: `id${index}`,
    name: `Appliance ${index}`,
    category: 'Other',
    powerWatts: 10,
    hoursPerDay: 1,
    daysPerPeriod: 1,
    quantity: 1,
  };
}

function scenarioRecord(index: number): Doc {
  return {
    id: `sc${index}`,
    name: `Scenario ${index}`,
    description: '',
    applianceOverrides: {},
    createdAt: STAMP,
  };
}

function documentWithCounts(
  applianceCount: number,
  scenarioCount: number,
  stamp: StampKey = 'exportedAt'
): Doc {
  const doc = makeDocument(stamp);
  doc.appliances = Array.from({ length: applianceCount }, (_unused, index) =>
    applianceRecord(index)
  );
  doc.scenarios = Array.from({ length: scenarioCount }, (_unused, index) => scenarioRecord(index));
  return doc;
}

// ---------------------------------------------------------------------------------------------
// Valid documents
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: valid documents', (mode) => {
  it('accepts a complete document and returns exactly the data fields', () => {
    const result = mode.validate(makeDocument(mode.stamp));
    expect(result.isValid).toBe(true);
    expect(result.errors).toEqual({});
    if (result.isValid) {
      expect(result.value).toStrictEqual(
        mode.name === 'import'
          ? EXPECTED_DATA
          : { version: '1.0', lastModified: STAMP, ...EXPECTED_DATA }
      );
    }
  });

  it('accepts the Demo_Data (26.3)', () => {
    const doc: Doc = { version: '1.0', [mode.stamp]: STAMP, ...cloneDoc(DEMO_DATA) };
    const result = mode.validate(doc);
    expect(result.isValid).toBe(true);
    if (result.isValid) {
      expect(result.value.appliances).toStrictEqual(DEMO_DATA.appliances);
      expect(result.value.settings).toStrictEqual(DEMO_DATA.settings);
      expect(result.value.isDemoData).toBe(true);
    }
  });

  it('accepts empty Appliance and Scenario lists (23.14)', () => {
    const doc = makeDocument(mode.stamp);
    doc.appliances = [];
    doc.scenarios = [];
    const result = mode.validate(doc);
    expect(result.isValid).toBe(true);
    if (result.isValid) {
      expect(result.value.appliances).toEqual([]);
      expect(result.value.scenarios).toEqual([]);
    }
  });

  it('accepts 200 Appliances and 50 Scenarios (23.16, 39.1)', () => {
    expect(mode.validate(documentWithCounts(200, 50, mode.stamp)).isValid).toBe(true);
  });

  it('rejects 201 Appliances with exactly one error and no per-record errors (23.16)', () => {
    const message = onlyError(mode, documentWithCounts(201, 0, mode.stamp), 'appliances');
    expect(message).toBe('A data set can hold at most 200 appliances.');
  });

  it('rejects 51 Scenarios with exactly one error (23.16)', () => {
    const message = onlyError(mode, documentWithCounts(0, 51, mode.stamp), 'scenarios');
    expect(message).toBe('A data set can hold at most 50 scenarios.');
  });

  it('accepts an empty override object (decision 9)', () => {
    const result = mode.validate(makeDocument(mode.stamp));
    expect(result.isValid && result.value.scenarios[1]?.applianceOverrides).toEqual({});
  });

  it('accepts a document whose objects have a null prototype', () => {
    const doc: Doc = Object.create(null);
    Object.assign(doc, makeDocument(mode.stamp));
    expect(Object.getPrototypeOf(doc)).toBeNull();
    expect(mode.validate(doc).isValid).toBe(true);
  });

  it('accepts frozen input and does not modify any input (deep compare)', () => {
    const doc = makeDocument(mode.stamp);
    const snapshotBefore = JSON.stringify(doc);
    expect(mode.validate(deepFreeze(doc)).isValid).toBe(true);
    expect(JSON.stringify(doc)).toBe(snapshotBefore);
    const bad = withValue(makeDocument(mode.stamp), ['settings', 'tariffPerKwh'], -1);
    const badBefore = JSON.stringify(bad);
    expect(mode.validate(bad).isValid).toBe(false);
    expect(JSON.stringify(bad)).toBe(badBefore);
  });

  it('returns fresh records, not the input objects', () => {
    const doc = makeDocument(mode.stamp);
    const result = mode.validate(doc);
    expect(result.isValid).toBe(true);
    if (result.isValid && isList(doc.appliances)) {
      expect(result.value.appliances[0]).not.toBe(doc.appliances[0]);
      expect(result.value.settings).not.toBe(doc.settings);
    }
  });
});

describe('mode specific results', () => {
  it('import: the value has no exportedAt, version or lastModified', () => {
    const result = validateExportDocument(makeDocument('exportedAt'));
    expect(result.isValid && Object.keys(result.value)).toEqual([
      'appliances',
      'settings',
      'scenarios',
      'isDemoData',
    ]);
  });

  it('snapshot: the value carries version first, then lastModified (decision 6)', () => {
    const result = validateSnapshot(makeDocument('lastModified'));
    expect(result.isValid && Object.keys(result.value)).toEqual([
      'version',
      'lastModified',
      'appliances',
      'settings',
      'scenarios',
      'isDemoData',
    ]);
    expect(result.isValid && result.value.lastModified).toBe(STAMP);
  });
});

// ---------------------------------------------------------------------------------------------
// Required fields
// ---------------------------------------------------------------------------------------------

const REQUIRED_TOP: readonly Path[] = [['appliances'], ['settings'], ['scenarios'], ['isDemoData']];
const REQUIRED_APPLIANCE = [
  'id',
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
] as const;
const REQUIRED_SETTINGS = [
  'tariffPerKwh',
  'currency',
  'billingPeriodDays',
  'isExampleTariff',
] as const;
const REQUIRED_SCENARIO = ['id', 'name', 'description', 'applianceOverrides', 'createdAt'] as const;

describe.each(MODES)('$name mode: required fields (23.4)', (mode) => {
  it.each(REQUIRED_TOP)('reports a missing top-level %s at its own path', (key) => {
    const doc = without(makeDocument(mode.stamp), [key]);
    expect(Object.keys(errorsOf(mode, doc))).toContain(key);
  });

  it.each(REQUIRED_APPLIANCE)('reports a missing appliances[1].%s', (field) => {
    const doc = without(makeDocument(mode.stamp), ['appliances', '1', field]);
    onlyError(mode, doc, `appliances[1].${field}`);
  });

  it.each(REQUIRED_SETTINGS)('reports a missing settings.%s', (field) => {
    const doc = without(makeDocument(mode.stamp), ['settings', field]);
    onlyError(mode, doc, `settings.${field}`);
  });

  it.each(REQUIRED_SCENARIO)('reports a missing scenarios[0].%s (decision 7)', (field) => {
    const doc = without(makeDocument(mode.stamp), ['scenarios', '0', field]);
    onlyError(mode, doc, `scenarios[0].${field}`);
  });

  it('treats an Appliance description as optional', () => {
    const doc = without(makeDocument(mode.stamp), ['appliances', '0', 'description']);
    expect(mode.validate(doc).isValid).toBe(true);
  });

  it.each([
    ['appliances', 'x', 'Appliances must be a list.'],
    ['scenarios', {}, 'Scenarios must be a list.'],
    ['settings', [], 'Settings must be an object.'],
    ['settings', null, 'Settings must be an object.'],
    ['isDemoData', 'false', 'Demo data flag must be true or false.'],
    ['isDemoData', 0, 'Demo data flag must be true or false.'],
    ['isDemoData', null, 'Demo data flag must be true or false.'],
  ])('reports %s = %j with its message', (key, bad, message) => {
    expect(onlyError(mode, withValue(makeDocument(mode.stamp), [key], bad), key)).toBe(message);
  });

  it.each([null, 5, 'x', [], true])(
    'reports a non-object Appliance %j at the record path',
    (bad) => {
      const doc = withValue(makeDocument(mode.stamp), ['appliances', '1'], bad);
      expect(onlyError(mode, doc, 'appliances[1]')).toBe('Appliance must be an object.');
    }
  );

  it.each([null, 5, 'x', [], true])(
    'reports a non-object Scenario %j at the record path',
    (bad) => {
      const doc = withValue(makeDocument(mode.stamp), ['scenarios', '1'], bad);
      expect(onlyError(mode, doc, 'scenarios[1]')).toBe('Scenario must be an object.');
    }
  );

  it.each([null, 5, 'x', [], true])('reports non-object applianceOverrides %j', (bad) => {
    const doc = withValue(makeDocument(mode.stamp), ['scenarios', '0', 'applianceOverrides'], bad);
    expect(onlyError(mode, doc, 'scenarios[0].applianceOverrides')).toBe(
      'Overrides must be an object keyed by appliance id.'
    );
  });

  it.each([null, 5, 'x', [], true])('reports a non-object Override %j', (bad) => {
    const path = ['scenarios', '0', 'applianceOverrides', 'a1'];
    expect(onlyError(mode, withValue(makeDocument(mode.stamp), path, bad), toErrorPath(path))).toBe(
      'Override must be an object.'
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Unknown keys
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: unknown keys are rejected', (mode) => {
  it.each([
    [[], 'extra'],
    [['settings'], 'settings.extra'],
    [['appliances', '0'], 'appliances[0].extra'],
    [['scenarios', '0'], 'scenarios[0].extra'],
    [['scenarios', '0', 'applianceOverrides', 'a1'], 'scenarios[0].applianceOverrides.a1.extra'],
  ])('rejects an extra key under %j at %s (decision 8 for appliances)', (parent, errorPath) => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, [...parent, 'extra'], 1);
    onlyError(mode, doc, errorPath);
  });

  it('reports the unknown-key message for a record key', () => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, ['appliances', '0', 'extra'], 1);
    expect(onlyError(mode, doc, 'appliances[0].extra')).toBe('This key is not allowed here.');
  });
});

describe('timestamp keys differ by mode', () => {
  it('import: lastModified is an unknown key', () => {
    const doc = makeDocument('exportedAt');
    doc.lastModified = STAMP;
    onlyError(IMPORT_MODE, doc, 'lastModified');
  });

  it('snapshot: exportedAt is an unknown key', () => {
    const doc = makeDocument('lastModified');
    doc.exportedAt = STAMP;
    onlyError(SNAPSHOT_MODE, doc, 'exportedAt');
  });

  it('import: exportedAt is optional (DP-19)', () => {
    const doc = makeDocument('exportedAt');
    delete doc.exportedAt;
    expect(validateExportDocument(doc).isValid).toBe(true);
  });

  it('snapshot: lastModified is required (20.2)', () => {
    const doc = makeDocument('lastModified');
    delete doc.lastModified;
    expect(onlyError(SNAPSHOT_MODE, doc, 'lastModified')).toBe(
      'Must be an ISO 8601 date and time with a time zone.'
    );
  });

  it.each([
    '2026-01-05T10:00:00Z',
    '2026-01-05T10:00:00+07:00',
    '2026-01-05T10:00:00.123456-03:30',
    '2028-02-29T23:59:59Z',
  ])('accepts %s as a time stamp', (stamp) => {
    for (const mode of MODES) {
      expect(mode.validate(withValue(makeDocument(mode.stamp), [mode.stamp], stamp)).isValid).toBe(
        true
      );
    }
  });

  it.each([
    'yesterday',
    '',
    '2026-01-05',
    '2026-01-05T10:00:00',
    '2026-01-05 10:00:00Z',
    '2026-02-30T00:00:00Z',
    '2027-02-29T00:00:00Z',
    '2026-01-05T24:00:00Z',
    5,
    null,
    true,
    {},
  ])('rejects %j as a time stamp', (stamp) => {
    for (const mode of MODES) {
      onlyError(mode, withValue(makeDocument(mode.stamp), [mode.stamp], stamp), mode.stamp);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Forbidden keys (23.8) and decisions 1 and 2
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: forbidden keys (23.8, decision 2)', (mode) => {
  const placements: readonly (readonly [string, Path])[] = [
    ['the top level', []],
    ['settings', ['settings']],
    ['an appliance', ['appliances', '2']],
    ['a scenario', ['scenarios', '1']],
    ['an override map', ['scenarios', '0', 'applianceOverrides']],
    ['an override', ['scenarios', '0', 'applianceOverrides', 'a1']],
  ];

  describe.each(FORBIDDEN)('key %s', (key) => {
    it.each(placements)('is reported when placed in %s', (_label, parent) => {
      const doc = makeDocument(mode.stamp);
      if (parent.length === 0) {
        Object.defineProperty(doc, key, { value: 1, enumerable: true, configurable: true });
      } else {
        setAt(doc, [...parent, key], { nested: true });
      }
      const target = parentOf(doc, [...parent, key]);
      expect(Object.keys(target)).toContain(key);
      const path = toErrorPath([...parent, key]);
      expect(onlyError(mode, doc, path)).toBe(FORBIDDEN_MESSAGE);
    });

    it('is reported when nested inside an array element of a nested object', () => {
      const doc = makeDocument(mode.stamp);
      // A computed key defines an own property, also for `__proto__`.
      setAt(doc, ['extra'], [{ list: [{ [key]: 1 }] }]);
      expect(Object.keys(parentOf(doc, ['extra', '0', 'list', '0', key]))).toContain(key);
      onlyError(mode, doc, `extra[0].list[0].${key}`);
    });
  });

  it.each(FORBIDDEN)('finds an own %s key created by JSON.parse', (key) => {
    const text = JSON.stringify(makeDocument(mode.stamp)).replace(
      '"settings":{',
      `"settings":{"${key}":{"x":1},`
    );
    const parsed: unknown = JSON.parse(text);
    expect(onlyError(mode, parsed, `settings.${key}`)).toBe(FORBIDDEN_MESSAGE);
  });

  it('does not treat a forbidden name used as an id VALUE as a forbidden key', () => {
    const doc = withValue(makeDocument(mode.stamp), ['appliances', '1', 'id'], 'constructor');
    expect(onlyError(mode, doc, 'appliances[1].id')).toBe(
      'Id must be 1 to 100 letters, digits, hyphens or underscores.'
    );
  });

  it('scans 20,000 levels of objects and arrays without a stack overflow', () => {
    const objectDoc = makeDocument(mode.stamp);
    objectDoc.extra = deepObject(20_000, {});
    expect(onlyError(mode, objectDoc, 'extra')).toBe('This key is not allowed here.');

    const arrayDoc = makeDocument(mode.stamp);
    arrayDoc.extra = deepArray(20_000, []);
    expect(onlyError(mode, arrayDoc, 'extra')).toBe('This key is not allowed here.');
  });

  it('finds a forbidden key at the bottom of a very deep structure', () => {
    const doc = makeDocument(mode.stamp);
    const bottom: unknown = JSON.parse('{"__proto__":1}');
    doc.extra = deepObject(20_000, bottom);
    const errors = errorsOf(mode, doc);
    const [path] = Object.keys(errors);
    expect(Object.keys(errors)).toHaveLength(1);
    expect(path?.startsWith('extra.a.a.a')).toBe(true);
    expect(path?.endsWith('.a.__proto__')).toBe(true);
    expect(path?.split('.')).toHaveLength(20_002);
  });

  it('reports a forbidden key and nothing else, even when other errors exist', () => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, ['settings', 'tariffPerKwh'], 'x');
    removeAt(doc, ['appliances']);
    setAt(doc, ['scenarios', '0', '__proto__'], 1);
    onlyError(mode, doc, 'scenarios[0].__proto__');
  });

  it('keeps the error map free of prototype effects for a "__proto__" path', () => {
    const doc = makeDocument(mode.stamp);
    Object.defineProperty(doc, '__proto__', { value: 1, enumerable: true, configurable: true });
    const errors = errorsOf(mode, doc);
    expect(Object.keys(errors)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(errors)).toBe(Object.prototype);
  });

  it('decision 1: a forbidden key plus a wrong version reports only the forbidden key', () => {
    const doc = withValue(makeDocument(mode.stamp), ['version'], '2.0');
    setAt(doc, ['settings', 'constructor'], 1);
    expect(onlyError(mode, doc, 'settings.constructor')).toBe(FORBIDDEN_MESSAGE);
    const missing = without(doc, ['version']);
    expect(onlyError(mode, missing, 'settings.constructor')).toBe(FORBIDDEN_MESSAGE);
  });
});

// ---------------------------------------------------------------------------------------------
// Version precedence (23.5), top-level non-objects, weird input
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: version and top-level shape', (mode) => {
  it.each<[string, unknown]>([
    ['another string', '2.0'],
    ['an empty string', ''],
    ['a string with a space', '1.0 '],
    ['the number 1', 1],
    ['the number 1.0', 1.0],
    ['null', null],
    ['a boolean', true],
    ['an object', { v: '1.0' }],
    ['an array', ['1.0']],
  ])('reports only the version error for %s', (_label, version) => {
    const doc = withValue(makeDocument(mode.stamp), ['version'], version);
    // Other errors exist but must not be reported (23.5).
    setAt(doc, ['settings', 'tariffPerKwh'], 'x');
    setAt(doc, ['appliances', '0', 'extra'], 1);
    removeAt(doc, ['isDemoData']);
    expect(onlyError(mode, doc, 'version')).toBe(VERSION_MESSAGE);
  });

  it('reports only the version error for a missing version', () => {
    const doc = without(makeDocument(mode.stamp), ['version']);
    setAt(doc, ['scenarios'], 'bad');
    expect(onlyError(mode, doc, 'version')).toBe(VERSION_MESSAGE);
  });

  it('names the expected version "1.0" in the message', () => {
    expect(onlyError(mode, { version: '9' }, 'version')).toContain('"1.0"');
  });

  it('reports a missing version for an empty object', () => {
    expect(onlyError(mode, {}, 'version')).toBe(VERSION_MESSAGE);
  });

  it('ignores an inherited version', () => {
    const doc: unknown = Object.create({ version: '1.0' });
    expect(errorsOf(mode, doc)).toEqual({ $: 'Data must be a JSON object.' });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['an array', []],
    ['a non-empty array', [makeDocument()]],
    ['a string', 'text'],
    ['a number', 42],
    ['NaN', Number.NaN],
    ['a boolean', false],
    ['a bigint', 10n],
    ['a symbol', Symbol('x')],
    ['a function', () => 1],
    ['a Map', new Map()],
    ['a Date', new Date(0)],
    ['a class instance', new (class Holder {})()],
  ])('reports only the $ error for %s', (_label, input) => {
    expect(onlyError(mode, input, '$')).toBe('Data must be a JSON object.');
  });

  it('does not throw for cyclic input and reports the cyclic key as unknown', () => {
    const doc = makeDocument(mode.stamp);
    doc.self = doc;
    expect(onlyError(mode, doc, 'self')).toBe('This key is not allowed here.');
    const nested = makeDocument(mode.stamp);
    setAt(nested, ['appliances', '0', 'back'], nested);
    expect(onlyError(mode, nested, 'appliances[0].back')).toBe('This key is not allowed here.');
  });

  it('reports a forbidden key inside a cyclic structure once', () => {
    const doc = makeDocument(mode.stamp);
    doc.self = doc;
    setAt(doc, ['settings', 'prototype'], 1);
    onlyError(mode, doc, 'settings.prototype');
  });
});

// ---------------------------------------------------------------------------------------------
// Duplicate ids (23.6, OD-02), orphan overrides (23.7, decision 10)
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: duplicate ids (23.6, OD-02)', (mode) => {
  it('lists every duplicated Appliance id once, in order of first repetition', () => {
    const doc = makeDocument(mode.stamp);
    const list = doc.appliances;
    if (!isList(list)) throw new Error('fixture');
    list.push({ ...applianceRecord(1), id: 'a2' }, { ...applianceRecord(2), id: 'a1' });
    list.push({ ...applianceRecord(3), id: 'a2' });
    expect(onlyError(mode, doc, 'appliances')).toBe(
      'These appliance ids are used more than once: a2, a1.'
    );
  });

  it('lists every duplicated Scenario id', () => {
    const doc = makeDocument(mode.stamp);
    const list = doc.scenarios;
    if (!isList(list)) throw new Error('fixture');
    list.push({ ...scenarioRecord(1), id: 's1' }, { ...scenarioRecord(2), id: 's2' });
    expect(onlyError(mode, doc, 'scenarios')).toBe(
      'These scenario ids are used more than once: s1, s2.'
    );
  });

  it('reports duplicates together with other record errors', () => {
    const doc = withValue(makeDocument(mode.stamp), ['appliances', '2', 'id'], 'a1');
    setAt(doc, ['appliances', '2', 'quantity'], 0);
    const errors = errorsOf(mode, doc);
    expect(Object.keys(errors).sort()).toEqual(['appliances', 'appliances[2].quantity']);
  });

  it('does not list ids that are invalid, which already have their own error', () => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, ['appliances', '1', 'id'], 'bad id');
    setAt(doc, ['appliances', '2', 'id'], 'bad id');
    setAt(doc, ['scenarios', '1', 'id'], 'bad id');
    setAt(doc, ['scenarios', '0', 'id'], 'bad id');
    const errors = errorsOf(mode, doc);
    expect(Object.keys(errors).sort()).toEqual([
      'appliances[1].id',
      'appliances[2].id',
      'scenarios[0].id',
      'scenarios[1].id',
    ]);
  });
});

describe('orphan overrides', () => {
  const ghostPath = ['scenarios', '0', 'applianceOverrides', 'ghost'];

  function documentWithGhost(mode: Mode, override: unknown): Doc {
    return withValue(makeDocument(mode.stamp), ghostPath, override);
  }

  it('import: rejects an override of an unknown id, naming the Scenario index and the id (23.7)', () => {
    const message = onlyError(
      IMPORT_MODE,
      documentWithGhost(IMPORT_MODE, { hoursPerDay: 2 }),
      'scenarios[0].applianceOverrides.ghost'
    );
    expect(message).toBe(ORPHAN_MESSAGE);
  });

  it('decision 10: snapshot tolerates the orphan and keeps it in the value', () => {
    const result = validateSnapshot(documentWithGhost(SNAPSHOT_MODE, { hoursPerDay: 2 }));
    expect(result.isValid).toBe(true);
    if (result.isValid) {
      expect(result.value.scenarios[0]?.applianceOverrides).toStrictEqual({
        a1: { hoursPerDay: 6, isExcluded: false },
        ghost: { hoursPerDay: 2 },
      });
    }
  });

  it('decision 10: a corrupt orphan value makes the snapshot invalid', () => {
    const doc = documentWithGhost(SNAPSHOT_MODE, { hoursPerDay: 99 });
    onlyError(SNAPSHOT_MODE, doc, 'scenarios[0].applianceOverrides.ghost.hoursPerDay');
    onlyError(
      SNAPSHOT_MODE,
      documentWithGhost(SNAPSHOT_MODE, 7),
      'scenarios[0].applianceOverrides.ghost'
    );
  });

  it('import: a corrupt orphan reports both the orphan and the value error', () => {
    const errors = errorsOf(IMPORT_MODE, documentWithGhost(IMPORT_MODE, { quantity: 0 }));
    expect(Object.keys(errors).sort()).toEqual([
      'scenarios[0].applianceOverrides.ghost',
      'scenarios[0].applianceOverrides.ghost.quantity',
    ]);
  });

  it('decision 4: the first message wins when two errors share one path', () => {
    // An orphan that is not an object reaches the same path twice: orphan first, type second.
    const message = onlyError(
      IMPORT_MODE,
      documentWithGhost(IMPORT_MODE, 7),
      'scenarios[0].applianceOverrides.ghost'
    );
    expect(message).toBe(ORPHAN_MESSAGE);
    expect(message).not.toBe('Override must be an object.');
  });

  it('import: no orphan check when the Appliance list cannot be read', () => {
    const notList = withValue(makeDocument('exportedAt'), ['appliances'], 'x');
    onlyError(IMPORT_MODE, notList, 'appliances');
    const tooMany = documentWithCounts(201, 1);
    setAt(tooMany, ['scenarios', '0', 'applianceOverrides'], { ghost: { quantity: 1 } });
    onlyError(IMPORT_MODE, tooMany, 'appliances');
  });

  it('import: an override of an Appliance listed in the file is accepted', () => {
    expect(validateExportDocument(makeDocument()).isValid).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// billingPeriodDays of the file bounds daysPerPeriod (23.10, 23.13, decision 11)
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: file billingPeriodDays', (mode) => {
  const overridePath = ['scenarios', '0', 'applianceOverrides', 'a1', 'daysPerPeriod'];

  it('rejects an Appliance daysPerPeriod above the file billingPeriodDays', () => {
    const doc = withValue(makeDocument(mode.stamp), ['settings', 'billingPeriodDays'], 25);
    const errors = errorsOf(mode, doc);
    expect(Object.keys(errors)).toEqual([
      'appliances[0].daysPerPeriod',
      'appliances[1].daysPerPeriod',
    ]);
    expect(errors['appliances[0].daysPerPeriod']).toContain('1 to 25');
  });

  it('rejects an Override daysPerPeriod above the file billingPeriodDays and accepts the bound', () => {
    const base = withValue(makeDocument(mode.stamp), ['settings', 'billingPeriodDays'], 30);
    expect(mode.validate(withValue(base, overridePath, 30)).isValid).toBe(true);
    const message = onlyError(mode, withValue(base, overridePath, 31), toErrorPath(overridePath));
    expect(message).toContain('1 to 30');
  });

  it.each<[string, unknown]>([
    ['too large', 400],
    ['zero', 0],
    ['fractional', 1.5],
    ['a numeric string', '30'],
    ['null', null],
  ])(
    'decision 11: billingPeriodDays %s keeps the settings error and bounds days by 366',
    (_l, bad) => {
      const doc = withValue(makeDocument(mode.stamp), ['settings', 'billingPeriodDays'], bad);
      setAt(doc, ['appliances', '0', 'daysPerPeriod'], 366);
      setAt(doc, ['scenarios', '0', 'applianceOverrides', 'a1', 'daysPerPeriod'], 367);
      const errors = errorsOf(mode, doc);
      expect(Object.keys(errors).sort()).toEqual([
        'scenarios[0].applianceOverrides.a1.daysPerPeriod',
        'settings.billingPeriodDays',
      ]);
      expect(errors['scenarios[0].applianceOverrides.a1.daysPerPeriod']).toContain('1 to 366');
      for (const message of Object.values(errors)) {
        expect(message).not.toContain('400');
        expect(message).not.toContain('1.5');
      }
    }
  );

  it('decision 11: non-object settings report one settings error and use 366', () => {
    const doc = withValue(makeDocument(mode.stamp), ['settings'], null);
    setAt(doc, ['appliances', '0', 'daysPerPeriod'], 366);
    onlyError(mode, doc, 'settings');
    setAt(doc, ['appliances', '0', 'daysPerPeriod'], 367);
    expect(Object.keys(errorsOf(mode, doc)).sort()).toEqual([
      'appliances[0].daysPerPeriod',
      'settings',
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// Value rules: numeric strings (23.10), 23.13 limits, 23.15 override keys, ids
// ---------------------------------------------------------------------------------------------

const OVERRIDE_BASE = ['scenarios', '0', 'applianceOverrides', 'a1'] as const;

const NUMERIC_FIELD_PATHS: readonly Path[] = [
  ['appliances', '1', 'powerWatts'],
  ['appliances', '1', 'hoursPerDay'],
  ['appliances', '1', 'daysPerPeriod'],
  ['appliances', '1', 'quantity'],
  ['settings', 'tariffPerKwh'],
  ['settings', 'billingPeriodDays'],
  [...OVERRIDE_BASE, 'hoursPerDay'],
  [...OVERRIDE_BASE, 'daysPerPeriod'],
  [...OVERRIDE_BASE, 'quantity'],
];

describe.each(MODES)('$name mode: value rules', (mode) => {
  it.each(NUMERIC_FIELD_PATHS.map((path) => [toErrorPath(path), path] as const))(
    'treats a numeric string at %s as a type error (23.10)',
    (errorPath, path) => {
      const doc = makeDocument(mode.stamp);
      // A valid value as text: the number 1 is valid for every one of these fields.
      const errors = errorsOf(mode, withValue(doc, path, '1'));
      expect(Object.keys(errors)).toContain(errorPath);
    }
  );

  it.each(NUMERIC_FIELD_PATHS.map((path) => [toErrorPath(path), path] as const))(
    'rejects NaN, Infinity and null at %s',
    (errorPath, path) => {
      for (const bad of [Number.NaN, Infinity, -Infinity, null, true]) {
        const doc = makeDocument(mode.stamp);
        setAt(doc, path, bad);
        expect(Object.keys(errorsOf(mode, doc))).toContain(errorPath);
      }
    }
  );

  it.each<[string, Path, unknown]>([
    ['name empty', ['appliances', '1', 'name'], ''],
    ['name whitespace only', ['appliances', '1', 'name'], ' \t\n'],
    ['name 101 code points', ['appliances', '1', 'name'], '😀'.repeat(101)],
    ['name not text', ['appliances', '1', 'name'], 5],
    ['description 501 code points', ['appliances', '1', 'description'], 'x'.repeat(501)],
    ['description not text', ['appliances', '1', 'description'], 5],
    ['category wrong case', ['appliances', '1', 'category'], 'cooling'],
    ['category unknown', ['appliances', '1', 'category'], 'Fridge'],
    ['power below minimum', ['appliances', '1', 'powerWatts'], 0.09],
    ['power above maximum', ['appliances', '1', 'powerWatts'], 50000.01],
    ['power 3 decimals', ['appliances', '1', 'powerWatts'], 1.234],
    ['hours zero', ['appliances', '1', 'hoursPerDay'], 0],
    ['hours above 24', ['appliances', '1', 'hoursPerDay'], 24.01],
    ['hours 3 decimals', ['appliances', '1', 'hoursPerDay'], 1.234],
    ['days zero', ['appliances', '1', 'daysPerPeriod'], 0],
    ['days fractional', ['appliances', '1', 'daysPerPeriod'], 1.5],
    ['days above period', ['appliances', '1', 'daysPerPeriod'], 31],
    ['quantity zero', ['appliances', '1', 'quantity'], 0],
    ['quantity 101', ['appliances', '1', 'quantity'], 101],
    ['quantity fractional', ['appliances', '1', 'quantity'], 1.5],
    ['tariff negative', ['settings', 'tariffPerKwh'], -1],
    ['tariff above maximum', ['settings', 'tariffPerKwh'], 100000.01],
    ['tariff 3 decimals', ['settings', 'tariffPerKwh'], 1.234],
    ['currency other', ['settings', 'currency'], 'USD'],
    ['billing period zero', ['settings', 'billingPeriodDays'], 0],
    ['billing period 367', ['settings', 'billingPeriodDays'], 367],
    ['billing period fractional', ['settings', 'billingPeriodDays'], 1.5],
    ['isExampleTariff text', ['settings', 'isExampleTariff'], 'yes'],
    ['scenario name empty', ['scenarios', '0', 'name'], ''],
    ['scenario name 101', ['scenarios', '0', 'name'], 'n'.repeat(101)],
    ['scenario description 501', ['scenarios', '0', 'description'], 'd'.repeat(501)],
    ['scenario description missing text', ['scenarios', '0', 'description'], null],
    ['createdAt impossible date', ['scenarios', '0', 'createdAt'], '2026-02-30T00:00:00Z'],
    ['createdAt no zone', ['scenarios', '0', 'createdAt'], '2026-01-01T00:00:00'],
    ['createdAt date only', ['scenarios', '0', 'createdAt'], '2026-01-01'],
    ['createdAt number', ['scenarios', '0', 'createdAt'], 1767225600000],
    ['override hours above 24', [...OVERRIDE_BASE, 'hoursPerDay'], 25],
    ['override hours zero', [...OVERRIDE_BASE, 'hoursPerDay'], 0],
    ['override days above period', [...OVERRIDE_BASE, 'daysPerPeriod'], 31],
    ['override days fractional', [...OVERRIDE_BASE, 'daysPerPeriod'], 0.5],
    ['override quantity 101', [...OVERRIDE_BASE, 'quantity'], 101],
    ['override isExcluded text', [...OVERRIDE_BASE, 'isExcluded'], 'true'],
    ['override isExcluded number', [...OVERRIDE_BASE, 'isExcluded'], 1],
  ])('rejects %s with an error at its own path (23.13)', (_label, path, bad) => {
    onlyError(mode, withValue(makeDocument(mode.stamp), path, bad), toErrorPath(path));
  });

  it('accepts every value at its inclusive limit (39.1)', () => {
    const doc = makeDocument(mode.stamp);
    const [first, second] = [
      ['appliances', '0'],
      ['appliances', '1'],
    ];
    if (first === undefined || second === undefined) throw new Error('fixture');
    setAt(doc, [...first, 'name'], '😀'.repeat(100));
    setAt(doc, [...first, 'description'], 'd'.repeat(500));
    setAt(doc, [...first, 'powerWatts'], 50000);
    setAt(doc, [...first, 'hoursPerDay'], 24);
    setAt(doc, [...first, 'quantity'], 100);
    setAt(doc, [...second, 'powerWatts'], 0.1);
    setAt(doc, [...second, 'hoursPerDay'], 0.01);
    setAt(doc, [...second, 'quantity'], 1);
    setAt(doc, [...second, 'description'], '');
    setAt(doc, ['settings', 'tariffPerKwh'], 100000);
    setAt(doc, ['scenarios', '0', 'name'], 'n'.repeat(100));
    setAt(doc, ['scenarios', '0', 'description'], 'd'.repeat(500));
    expect(mode.validate(doc).isValid).toBe(true);
    setAt(doc, ['settings', 'tariffPerKwh'], 0);
    setAt(doc, ['settings', 'billingPeriodDays'], 366);
    setAt(doc, ['appliances', '0', 'daysPerPeriod'], 366);
    setAt(doc, [...OVERRIDE_BASE, 'daysPerPeriod'], 366);
    expect(mode.validate(doc).isValid).toBe(true);
    setAt(doc, ['settings', 'billingPeriodDays'], 1);
    for (const index of ['0', '1', '2']) setAt(doc, ['appliances', index, 'daysPerPeriod'], 1);
    setAt(doc, [...OVERRIDE_BASE, 'daysPerPeriod'], 1);
    expect(mode.validate(doc).isValid).toBe(true);
  });

  it('23.15: rejects powerWatts and other keys inside an override, naming the key', () => {
    for (const key of ['powerWatts', 'name', 'category', 'description', 'id']) {
      const doc = makeDocument(mode.stamp);
      setAt(doc, [...OVERRIDE_BASE, key], key === 'powerWatts' ? 100 : 'x');
      const path = `scenarios[0].applianceOverrides.a1.${key}`;
      expect(onlyError(mode, doc, path)).toContain(key);
    }
  });

  it('accepts an override with only isExcluded, only daysPerPeriod, or all four fields', () => {
    for (const override of [
      { isExcluded: true },
      { daysPerPeriod: 3 },
      { hoursPerDay: 1.5, daysPerPeriod: 2, quantity: 3, isExcluded: false },
    ]) {
      expect(
        mode.validate(withValue(makeDocument(mode.stamp), OVERRIDE_BASE, override)).isValid
      ).toBe(true);
    }
  });

  it('treats an override field whose value is undefined as absent', () => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, [...OVERRIDE_BASE, 'quantity'], undefined);
    const result = mode.validate(doc);
    expect(result.isValid && result.value.scenarios[0]?.applianceOverrides.a1).toStrictEqual({
      hoursPerDay: 6,
      isExcluded: false,
    });
  });

  it.each<[string, unknown]>([
    ['with a space', 'bad id'],
    ['empty', ''],
    ['with a slash', 'a/b'],
    ['with a dot', 'a.b'],
    ['non-ASCII', 'é'],
    ['101 characters', 'x'.repeat(101)],
    ['a number', 5],
    ['null', null],
    ['constructor', 'constructor'],
    ['__proto__', '__proto__'],
    ['prototype', 'prototype'],
  ])('rejects an Appliance id and a Scenario id that are %s', (_label, id) => {
    const idMessage = 'Id must be 1 to 100 letters, digits, hyphens or underscores.';
    expect(
      onlyError(
        mode,
        withValue(makeDocument(mode.stamp), ['appliances', '2', 'id'], id),
        'appliances[2].id'
      )
    ).toBe(idMessage);
    expect(
      onlyError(
        mode,
        withValue(makeDocument(mode.stamp), ['scenarios', '1', 'id'], id),
        'scenarios[1].id'
      )
    ).toBe(idMessage);
  });

  it.each(['x'.repeat(100), '10', '2', 'A_b-9', 'demo-ac'])('accepts the id %s', (id) => {
    const doc = withValue(makeDocument(mode.stamp), ['appliances', '2', 'id'], id);
    expect(mode.validate(doc).isValid).toBe(true);
  });

  it('keeps the Appliance and Scenario order of the file', () => {
    const doc = makeDocument(mode.stamp);
    const result = mode.validate(
      withValue(withValue(doc, ['appliances', '0', 'id'], 'z'), ['scenarios', '0', 'id'], 'zz')
    );
    // Overrides keyed by the renamed Appliance are orphans: snapshot keeps them, import rejects.
    if (mode.name === 'snapshot') {
      expect(result.isValid && result.value.appliances.map((a) => a.id)).toEqual(['z', 'a2', 'a3']);
      expect(result.isValid && result.value.scenarios.map((s) => s.id)).toEqual(['zz', 's2']);
    } else {
      expect(result.isValid).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Path format, collected errors, no value leaks, no partial result
// ---------------------------------------------------------------------------------------------

describe.each(MODES)('$name mode: error paths and messages', (mode) => {
  it('uses zero-based JSON paths', () => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, ['appliances', '2', 'powerWatts'], 0);
    setAt(doc, [...OVERRIDE_BASE, 'hoursPerDay'], 25);
    setAt(doc, ['settings', 'billingPeriodDays'], 0);
    setAt(doc, ['scenarios', '1', 'name'], '');
    expect(Object.keys(errorsOf(mode, doc)).sort()).toEqual([
      'appliances[2].powerWatts',
      'scenarios[0].applianceOverrides.a1.hoursPerDay',
      'scenarios[1].name',
      'settings.billingPeriodDays',
    ]);
  });

  it('collects every error of a document with many defects', () => {
    const doc = makeDocument(mode.stamp);
    setAt(doc, [mode.stamp], 'bad');
    setAt(doc, ['isDemoData'], 'no');
    setAt(doc, ['settings', 'currency'], 'USD');
    setAt(doc, ['settings', 'extra'], 1);
    setAt(doc, ['appliances', '0', 'category'], 'x');
    setAt(doc, ['appliances', '1', 'id'], 'a3');
    setAt(doc, ['scenarios', '0', 'createdAt'], 'bad');
    setAt(doc, ['scenarios', '1', 'applianceOverrides', 'a2'], { quantity: 0 });
    expect(Object.keys(errorsOf(mode, doc)).sort()).toEqual(
      [
        mode.stamp,
        'isDemoData',
        'settings.currency',
        'settings.extra',
        'appliances[0].category',
        'appliances',
        'scenarios[0].createdAt',
        'scenarios[1].applianceOverrides.a2.quantity',
        // a2 no longer exists in the file: the import also flags the orphan, the snapshot does not.
        ...(mode.name === 'import' ? ['scenarios[1].applianceOverrides.a2'] : []),
      ].sort()
    );
  });

  const sentinelText = 'PWLEAK_7c1e9b_sentinel';
  const sentinelNumber = 31337.77123;

  it('never echoes a field value in a message (28.3, DP-19)', () => {
    const doc = makeDocument(mode.stamp);
    const { leaves } = walkDocument(doc);
    expect(leaves.length).toBeGreaterThan(30);
    let checked = 0;
    for (const leaf of leaves) {
      for (const candidate of [
        sentinelText,
        { leak: sentinelText },
        [sentinelText],
        sentinelNumber,
      ]) {
        // Replace the leaf in place, validate, then restore it.
        const define = (value: unknown): void => {
          Object.defineProperty(leaf.parent, leaf.key, {
            value,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        };
        define(candidate);
        const result = mode.validate(doc);
        define(leaf.value);
        for (const [path, message] of Object.entries(result.errors)) {
          expect(`${path}: ${message}`, leaf.path).not.toContain(sentinelText);
          expect(message, leaf.path).not.toContain('31337');
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(120);
    expect(mode.validate(doc).isValid).toBe(true);
  });

  it('echoes only the documented values: duplicate ids and override keys', () => {
    const duplicate = withValue(makeDocument(mode.stamp), ['appliances', '1', 'id'], 'a1');
    expect(onlyError(mode, duplicate, 'appliances')).toContain('a1');
    const unknownKey = makeDocument(mode.stamp);
    setAt(unknownKey, [...OVERRIDE_BASE, 'powerWatts'], 1);
    expect(Object.keys(errorsOf(mode, unknownKey))).toEqual([
      `${toErrorPath(OVERRIDE_BASE)}.powerWatts`,
    ]);
  });

  it('returns no value when invalid and an empty error object when valid', () => {
    const bad = mode.validate(withValue(makeDocument(mode.stamp), ['isDemoData'], 1));
    expect(bad).not.toHaveProperty('value');
    expect(bad.isValid).toBe(false);
    const good = mode.validate(makeDocument(mode.stamp));
    expect(good.isValid).toBe(true);
    expect(good.errors).toEqual({});
  });
});

// ---------------------------------------------------------------------------------------------
// Properties 37–40
// ---------------------------------------------------------------------------------------------

/** Adds an override of an unknown id (an orphan) to every Scenario; the oracle is the input itself. */
function withOrphans(data: PersistedData): PersistedData {
  const taken = new Set(data.appliances.map((appliance) => appliance.id));
  return {
    ...data,
    scenarios: data.scenarios.map((scenario, index) => {
      let ghost = `ghost-${index}`;
      while (taken.has(ghost)) {
        ghost += '_';
      }
      return {
        ...scenario,
        applianceOverrides: { ...scenario.applianceOverrides, [ghost]: { quantity: 3 } },
      };
    }),
  };
}

/** Renames Appliance ids to descending integers ("5", "4", …) so object key order differs from list order. */
function withIntegerLikeIds(data: PersistedData): PersistedData {
  const renamed = new Map(
    data.appliances.map((appliance, index) => [
      appliance.id,
      String(data.appliances.length - index),
    ])
  );
  return {
    ...data,
    appliances: data.appliances.map((appliance) => ({
      ...appliance,
      id: renamed.get(appliance.id) ?? appliance.id,
    })),
    scenarios: data.scenarios.map((scenario) => ({
      ...scenario,
      applianceOverrides: Object.fromEntries(
        Object.entries(scenario.applianceOverrides).map(([id, override]) => [
          renamed.get(id) ?? id,
          override,
        ])
      ),
    })),
  };
}

/**
 * Copies a value into plain objects and arrays. The generators build records with a null
 * prototype, while the Importer returns ordinary objects; `toStrictEqual` compares prototypes.
 */
function toPlain(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => toPlain(item));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toPlain(item)]));
  }
  return value;
}

const arbRoundTripCase = fc.record({
  data: arbPersistedData,
  hasIntegerIds: fc.boolean(),
  hasOrphans: fc.boolean(),
});

interface PreparedCase {
  /** What the Importer must return: the data without orphans (22.5). */
  readonly expected: PersistedData;
  /** What is exported: the expected data plus orphans, when requested. */
  readonly input: PersistedData;
}

function prepareCase(testCase: {
  data: PersistedData;
  hasIntegerIds: boolean;
  hasOrphans: boolean;
}): PreparedCase {
  const expected = testCase.hasIntegerIds ? withIntegerLikeIds(testCase.data) : testCase.data;
  return { expected, input: testCase.hasOrphans ? withOrphans(expected) : expected };
}

describe('Property 37: Export/import round trip', () => {
  // Feature: plugwise, Property 37: Export/import round trip
  // **Validates: Requirements 25.1, 25.2, 22.4, 22.5, 24.2**
  it('exporting and importing returns the original data, without orphan overrides', () => {
    let runs = 0;
    let orphanRuns = 0;
    let integerRuns = 0;
    let emptyRuns = 0;
    let absentDescriptions = 0;
    fc.assert(
      fc.property(arbRoundTripCase, (testCase) => {
        runs += 1;
        const { expected, input } = prepareCase(testCase);
        if (input !== expected && input.scenarios.length > 0) orphanRuns += 1;
        if (testCase.hasIntegerIds && expected.appliances.length > 1) integerRuns += 1;
        if (expected.appliances.length === 0 || expected.scenarios.length === 0) emptyRuns += 1;
        absentDescriptions += expected.appliances.filter((a) => a.description === undefined).length;
        const context = `input=${JSON.stringify(input)}`;

        const text = serializeExportFile(buildExportFile(input, EXPORTED_AT));
        const parsed: unknown = JSON.parse(text);
        const result = validateExportDocument(parsed);

        expect(result.isValid, context).toBe(true);
        if (result.isValid) {
          // 25.1 (a)–(c): same lists in the same order, same field sets, strict value equality.
          expect(result.value, context).toStrictEqual(toPlain(expected));
          expect(
            result.value.appliances.map((appliance) => appliance.id),
            context
          ).toEqual(expected.appliances.map((appliance) => appliance.id));
          expect(
            result.value.scenarios.map((scenario) => scenario.id),
            context
          ).toEqual(expected.scenarios.map((scenario) => scenario.id));
          result.value.appliances.forEach((appliance, index) => {
            expect('description' in appliance, context).toBe(
              expected.appliances[index]?.description !== undefined
            );
          });
          // 25.1 (d): every createdAt is the same instant (here the same text).
          result.value.scenarios.forEach((scenario, index) => {
            expect(scenario.createdAt, context).toBe(expected.scenarios[index]?.createdAt);
          });
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(orphanRuns).toBeGreaterThan(0);
    expect(integerRuns).toBeGreaterThan(0);
    expect(emptyRuns).toBeGreaterThan(0);
    expect(absentDescriptions).toBeGreaterThan(0);
  });
});

describe('Property 38: Export is idempotent', () => {
  // Feature: plugwise, Property 38: Export is idempotent
  // **Validates: Requirements 25.3**
  it('exporting the data and the data of one export/import cycle gives identical bytes', () => {
    let runs = 0;
    let nonEmptyRuns = 0;
    fc.assert(
      fc.property(arbRoundTripCase, (testCase) => {
        runs += 1;
        const { input } = prepareCase(testCase);
        if (input.appliances.length > 0) nonEmptyRuns += 1;
        const context = `input=${JSON.stringify(input)}`;

        const first = serializeExportFile(buildExportFile(input, EXPORTED_AT));
        const parsed: unknown = JSON.parse(first);
        const imported = validateExportDocument(parsed);
        expect(imported.isValid, context).toBe(true);
        if (imported.isValid) {
          const second = serializeExportFile(buildExportFile(imported.value, EXPORTED_AT));
          expect(second === first, context).toBe(true);
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(nonEmptyRuns).toBeGreaterThan(0);
  });
});

const MUTATION_CATEGORIES = [
  'wrongType',
  'outOfRange',
  'missingField',
  'extraKey',
  'numericString',
  'overridePowerWatts',
] as const;
type MutationCategory = (typeof MUTATION_CATEGORIES)[number];

const LEAK_TEXT = 'PWLEAK_4d2f_sentinel';

function pick<T>(items: readonly T[], seed: number): T {
  const item = items[seed % items.length];
  if (item === undefined) {
    throw new Error('Nothing to pick from');
  }
  return item;
}

function isOptionalLeaf(leaf: WalkedValue): boolean {
  return (
    leaf.path === 'exportedAt' ||
    /^appliances\[\d+\]\.description$/.test(leaf.path) ||
    leaf.path.includes('.applianceOverrides.')
  );
}

/** Adds a valid Appliance and Scenario when a list is empty, so every defect kind has a target. */
function ensureRecords(doc: Doc, minimum: number): void {
  const appliances = doc.appliances;
  const scenarios = doc.scenarios;
  if (!isList(appliances) || !isList(scenarios)) {
    throw new Error('Expected lists');
  }
  const taken = new Set(
    appliances.map((appliance) => (isRecord(appliance) ? String(appliance.id) : ''))
  );
  while (appliances.length < minimum) {
    let id = `extra-${appliances.length}`;
    while (taken.has(id)) id += '_';
    taken.add(id);
    appliances.push({ ...applianceRecord(0), id });
  }
  const takenScenarios = new Set(
    scenarios.map((scenario) => (isRecord(scenario) ? String(scenario.id) : ''))
  );
  while (scenarios.length < minimum) {
    let id = `extra-sc-${scenarios.length}`;
    while (takenScenarios.has(id)) id += '_';
    takenScenarios.add(id);
    scenarios.push({ ...scenarioRecord(0), id });
  }
}

function matchesPath(errorPath: string, mutatedPath: string): boolean {
  return (
    errorPath === mutatedPath ||
    errorPath.startsWith(`${mutatedPath}.`) ||
    errorPath.startsWith(`${mutatedPath}[`)
  );
}

/** Applies one mutation of `category` to `doc` and returns the path the importer must name. */
function mutate(doc: Doc, category: MutationCategory, seed: number): string {
  const { leaves, objects } = walkDocument(doc);
  const defineAt = (parent: Doc, key: string, value: unknown): void => {
    Object.defineProperty(parent, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
  switch (category) {
    case 'wrongType': {
      const leaf = pick(leaves, seed);
      defineAt(leaf.parent, leaf.key, typeof leaf.value === 'string' ? 12345 : LEAK_TEXT);
      return leaf.path;
    }
    case 'outOfRange': {
      const leaf = pick(
        leaves.filter((candidate) => typeof candidate.value === 'number'),
        seed
      );
      defineAt(leaf.parent, leaf.key, seed % 2 === 0 ? -1 : 1_000_000_000);
      return leaf.path;
    }
    case 'missingField': {
      const leaf = pick(
        leaves.filter((candidate) => !isOptionalLeaf(candidate)),
        seed
      );
      Reflect.deleteProperty(leaf.parent, leaf.key);
      return leaf.path;
    }
    case 'extraKey': {
      const target = pick(objects, seed);
      defineAt(target.node, 'extra', 1);
      return target.path === '' ? 'extra' : `${target.path}.extra`;
    }
    case 'numericString': {
      const leaf = pick(
        leaves.filter((candidate) => typeof candidate.value === 'number'),
        seed
      );
      defineAt(leaf.parent, leaf.key, String(leaf.value));
      return leaf.path;
    }
    case 'overridePowerWatts': {
      ensureRecords(doc, 1);
      const appliances = doc.appliances;
      const scenarios = doc.scenarios;
      if (!isList(appliances) || !isList(scenarios)) throw new Error('Expected lists');
      const scenarioIndex = seed % scenarios.length;
      const appliance = pick(appliances, seed);
      const scenario = scenarios[scenarioIndex];
      if (!isRecord(appliance) || !isRecord(scenario) || !isRecord(scenario.applianceOverrides)) {
        throw new Error('Unexpected fixture');
      }
      const id = String(appliance.id);
      const existing = scenario.applianceOverrides[id];
      const override: Doc = isRecord(existing) ? existing : {};
      defineAt(override, 'powerWatts', 100);
      defineAt(scenario.applianceOverrides, id, override);
      return `scenarios[${scenarioIndex}].applianceOverrides.${id}.powerWatts`;
    }
  }
}

describe('Property 39: Rejected imports change nothing and name the problem', () => {
  // Feature: plugwise, Property 39: Rejected imports change nothing and name the problem
  // **Validates: Requirements 23.1, 23.4, 23.9, 23.10, 23.13, 23.15, 23.17, 32.4**
  it('a single mutation of a valid file is rejected with an error at the mutated field', () => {
    let runs = 0;
    const perCategory: Record<MutationCategory, number> = {
      wrongType: 0,
      outOfRange: 0,
      missingField: 0,
      extraKey: 0,
      numericString: 0,
      overridePowerWatts: 0,
    };
    fc.assert(
      fc.property(
        fc.record({
          data: arbPersistedData,
          category: fc.constantFrom(...MUTATION_CATEGORIES),
          seed: fc.nat(),
        }),
        ({ data, category, seed }) => {
          runs += 1;
          perCategory[category] += 1;
          const doc = cloneDoc(buildExportFile(data, EXPORTED_AT));
          expect(validateExportDocument(doc).isValid).toBe(true);

          const mutatedPath = mutate(doc, category, seed);
          const before = structuredClone(doc);
          const context = `category=${category} path=${mutatedPath} input=${JSON.stringify(doc)}`;
          const result = validateExportDocument(doc);

          expect(result.isValid, context).toBe(false);
          expect('value' in result, context).toBe(false);
          const paths = Object.keys(result.errors);
          expect(
            paths.some((path) => matchesPath(path, mutatedPath)),
            `${context} errors=${JSON.stringify(result.errors)}`
          ).toBe(true);
          for (const message of Object.values(result.errors)) {
            expect(message, context).not.toContain(LEAK_TEXT);
          }
          // 23.9, 23.17: the validator keeps no state and leaves its input untouched.
          expect(doc, context).toStrictEqual(before);
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    for (const category of MUTATION_CATEGORIES) {
      expect(perCategory[category], category).toBeGreaterThan(0);
    }
  });
});

const STRUCTURAL_KINDS = [
  'wrongVersion',
  'duplicateAppliances',
  'duplicateScenarios',
  'orphanOverride',
  'forbiddenKey',
  'nonObject',
] as const;
type StructuralKind = (typeof STRUCTURAL_KINDS)[number];

const arbBadVersion: fc.Arbitrary<unknown> = fc.oneof(
  fc.string().filter((text) => text !== '1.0'),
  fc.integer(),
  fc.double(),
  fc.boolean(),
  fc.constant(null),
  fc.constant(undefined)
);

const arbNonObject: fc.Arbitrary<unknown> = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.array(fc.integer()),
  fc.string(),
  fc.double(),
  fc.boolean()
);

/** Ids that occur more than once, in order of their second occurrence; written independently of the validator. */
function expectedDuplicates(records: unknown): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  if (!isList(records)) return duplicates;
  for (const record of records) {
    const id = isRecord(record) ? String(record.id) : '';
    if (seen.has(id) && !duplicates.includes(id)) duplicates.push(id);
    seen.add(id);
  }
  return duplicates;
}

/** Makes `pairs` records take the id of a neighbour. */
function duplicateIds(list: unknown, seed: number, pairs: number): void {
  if (!isList(list)) throw new Error('Expected a list');
  for (let step = 0; step < pairs; step += 1) {
    const source = list[(seed + 2 * step) % list.length];
    const destination = list[(seed + 2 * step + 1) % list.length];
    if (isRecord(source) && isRecord(destination)) {
      destination.id = source.id;
    }
  }
}

describe('Property 40: Import structural error conditions', () => {
  // Feature: plugwise, Property 40: Import structural error conditions
  // **Validates: Requirements 23.2, 23.5, 23.6, 23.7, 23.8**
  it('each structural defect yields its documented error', () => {
    let runs = 0;
    const perKind: Record<StructuralKind, number> = {
      wrongVersion: 0,
      duplicateAppliances: 0,
      duplicateScenarios: 0,
      orphanOverride: 0,
      forbiddenKey: 0,
      nonObject: 0,
    };
    fc.assert(
      fc.property(
        fc.record({
          data: arbPersistedData,
          kind: fc.constantFrom(...STRUCTURAL_KINDS),
          seed: fc.nat(),
          pairs: fc.integer({ min: 1, max: 3 }),
          alsoCorrupt: fc.boolean(),
          version: arbBadVersion,
          notAnObject: arbNonObject,
        }),
        ({ data, kind, seed, pairs, alsoCorrupt, version, notAnObject }) => {
          runs += 1;
          perKind[kind] += 1;
          const doc = cloneDoc(buildExportFile(data, EXPORTED_AT));
          ensureRecords(doc, 2);
          const context = `kind=${kind} input=${JSON.stringify(doc)}`;

          if (kind === 'wrongVersion') {
            if (version === undefined) {
              Reflect.deleteProperty(doc, 'version');
            } else {
              doc.version = version;
            }
            if (alsoCorrupt) {
              setAt(doc, ['settings', 'tariffPerKwh'], 'x');
              Reflect.deleteProperty(doc, 'isDemoData');
            }
            const errors = validateExportDocument(doc).errors;
            expect(errors, context).toStrictEqual({ version: VERSION_MESSAGE });
          } else if (kind === 'duplicateAppliances' || kind === 'duplicateScenarios') {
            const key = kind === 'duplicateAppliances' ? 'appliances' : 'scenarios';
            const noun = kind === 'duplicateAppliances' ? 'appliance' : 'scenario';
            duplicateIds(doc[key], seed, pairs);
            const duplicates = expectedDuplicates(doc[key]);
            expect(duplicates.length, context).toBeGreaterThan(0);
            const result = validateExportDocument(doc);
            expect(result.isValid, context).toBe(false);
            expect(result.errors[key], context).toBe(
              `These ${noun} ids are used more than once: ${duplicates.join(', ')}.`
            );
          } else if (kind === 'orphanOverride') {
            const scenarios = doc.scenarios;
            const appliances = doc.appliances;
            if (!isList(scenarios) || !isList(appliances)) throw new Error('Expected lists');
            const index = seed % scenarios.length;
            const taken = new Set(appliances.map((a) => (isRecord(a) ? String(a.id) : '')));
            let ghost = 'ghost';
            while (taken.has(ghost)) ghost += '_';
            setAt(doc, ['scenarios', String(index), 'applianceOverrides', ghost], { quantity: 1 });
            const path = `scenarios[${index}].applianceOverrides.${ghost}`;
            const result = validateExportDocument(doc);
            expect(result.isValid, context).toBe(false);
            expect(result.errors, context).toStrictEqual({ [path]: ORPHAN_MESSAGE });
          } else if (kind === 'forbiddenKey') {
            const container = pick(walkDocument(doc).objects, seed);
            const key = pick(FORBIDDEN, seed + pairs);
            Object.defineProperty(container.node, key, {
              value: { nested: 1 },
              enumerable: true,
              writable: true,
              configurable: true,
            });
            if (alsoCorrupt) {
              // Precedence (decision 1): the version is wrong as well, only the key is reported.
              doc.version = '9.9';
            }
            const path = container.path === '' ? key : `${container.path}.${key}`;
            const result = validateExportDocument(doc);
            expect(result.isValid, context).toBe(false);
            expect(result.errors, context).toStrictEqual({ [path]: FORBIDDEN_MESSAGE });
          } else {
            const result = validateExportDocument(notAnObject);
            expect(result.isValid, context).toBe(false);
            expect(result.errors, context).toStrictEqual({ $: 'Data must be a JSON object.' });
          }
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    for (const kind of STRUCTURAL_KINDS) {
      expect(perKind[kind], kind).toBeGreaterThan(0);
    }
  });
});
