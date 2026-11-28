/**
 * Tests of the pure Export_File and Application_Snapshot builders (Task 14.2; requirements
 * 22.1–22.5, 20.2, 25.1–25.3; design §3.5, §7.2, §7.3, §7.7; DP-12, DP-18).
 *
 * The export SERVICE (download, clock, Blob) is a later task and does not exist yet. This file lives
 * in `tests/unit/services/` as the traceability table of tasks.md names it, but it imports the
 * domain serialization modules (`@/domain/serialization/export-file` and `.../snapshot`) and tests
 * the pure builders, the serializers and the file-name helper those modules export.
 */
import { describe, expect, it } from 'vitest';
import type { Appliance } from '@/domain/models/appliance';
import type { ExportFile, PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { ApplianceOverride, Scenario } from '@/domain/models/scenario';
import {
  buildExportFile,
  copyAppliance,
  copyOverride,
  copyOverrideMap,
  copyScenario,
  copySettings,
  exportFileName,
  serializeExportFile,
} from '@/domain/serialization/export-file';
import { buildSnapshot, serializeSnapshot } from '@/domain/serialization/snapshot';
import { validateExportDocument, validateSnapshot } from '@/domain/validation/data-set';

const EXPORTED_AT = '2026-02-03T04:05:06.000Z';
const LAST_MODIFIED = '2026-03-04T05:06:07.123Z';

const APPLIANCE_KEYS = [
  'id',
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'description',
];
const SETTINGS_KEYS = ['tariffPerKwh', 'currency', 'billingPeriodDays', 'isExampleTariff'];
const SCENARIO_KEYS = ['id', 'name', 'description', 'applianceOverrides', 'createdAt'];
const OVERRIDE_KEYS = ['hoursPerDay', 'daysPerPeriod', 'quantity', 'isExcluded'];

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((child: unknown) => deepFreeze(child));
    Object.freeze(value);
  }
  return value;
}

/** Same data as `CANONICAL_TEXT`, with the keys of every record in a scrambled order. */
const CANONICAL_DATA: PersistedData = {
  isDemoData: false,
  scenarios: [
    {
      createdAt: '2026-01-01T00:00:00.000Z',
      applianceOverrides: {
        beta: { isExcluded: false },
        alpha: { isExcluded: true, quantity: 2, daysPerPeriod: 20, hoursPerDay: 6.5 },
      },
      description: 'Less AC',
      name: 'Scenario "one"',
      id: 's1',
    },
    {
      createdAt: '2026-01-02T00:00:00+07:00',
      applianceOverrides: {},
      description: '',
      name: 'Empty',
      id: 's2',
    },
  ],
  settings: {
    isExampleTariff: false,
    billingPeriodDays: 30,
    currency: 'IDR',
    tariffPerKwh: 1500.5,
  },
  appliances: [
    {
      quantity: 1,
      description: 'Café 😀 \u0000',
      daysPerPeriod: 30,
      hoursPerDay: 8,
      powerWatts: 500,
      category: 'Cooling',
      name: 'AC',
      id: 'alpha',
    },
    {
      quantity: 2,
      daysPerPeriod: 25,
      hoursPerDay: 0.5,
      powerWatts: 0.1,
      category: 'Other',
      name: 'Fan',
      id: 'beta',
    },
  ],
};

/** The oracle, written out by hand: two-space indent, canonical key order, trailing newline. */
const CANONICAL_TEXT = [
  '{',
  '  "version": "1.0",',
  '  "exportedAt": "2026-02-03T04:05:06.000Z",',
  '  "appliances": [',
  '    {',
  '      "id": "alpha",',
  '      "name": "AC",',
  '      "category": "Cooling",',
  '      "powerWatts": 500,',
  '      "hoursPerDay": 8,',
  '      "daysPerPeriod": 30,',
  '      "quantity": 1,',
  '      "description": "Café 😀 \\u0000"',
  '    },',
  '    {',
  '      "id": "beta",',
  '      "name": "Fan",',
  '      "category": "Other",',
  '      "powerWatts": 0.1,',
  '      "hoursPerDay": 0.5,',
  '      "daysPerPeriod": 25,',
  '      "quantity": 2',
  '    }',
  '  ],',
  '  "settings": {',
  '    "tariffPerKwh": 1500.5,',
  '    "currency": "IDR",',
  '    "billingPeriodDays": 30,',
  '    "isExampleTariff": false',
  '  },',
  '  "scenarios": [',
  '    {',
  '      "id": "s1",',
  '      "name": "Scenario \\"one\\"",',
  '      "description": "Less AC",',
  '      "applianceOverrides": {',
  '        "alpha": {',
  '          "hoursPerDay": 6.5,',
  '          "daysPerPeriod": 20,',
  '          "quantity": 2,',
  '          "isExcluded": true',
  '        },',
  '        "beta": {',
  '          "isExcluded": false',
  '        }',
  '      },',
  '      "createdAt": "2026-01-01T00:00:00.000Z"',
  '    },',
  '    {',
  '      "id": "s2",',
  '      "name": "Empty",',
  '      "description": "",',
  '      "applianceOverrides": {},',
  '      "createdAt": "2026-01-02T00:00:00+07:00"',
  '    }',
  '  ],',
  '  "isDemoData": false',
  '}',
  '',
].join('\n');

/** The same document as a plain object literal in canonical order, for the `JSON.stringify` oracle. */
const CANONICAL_OBJECT = {
  version: '1.0',
  exportedAt: EXPORTED_AT,
  appliances: [
    {
      id: 'alpha',
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
      description: 'Café 😀 \u0000',
    },
    {
      id: 'beta',
      name: 'Fan',
      category: 'Other',
      powerWatts: 0.1,
      hoursPerDay: 0.5,
      daysPerPeriod: 25,
      quantity: 2,
    },
  ],
  settings: {
    tariffPerKwh: 1500.5,
    currency: 'IDR',
    billingPeriodDays: 30,
    isExampleTariff: false,
  },
  scenarios: [
    {
      id: 's1',
      name: 'Scenario "one"',
      description: 'Less AC',
      applianceOverrides: {
        alpha: { hoursPerDay: 6.5, daysPerPeriod: 20, quantity: 2, isExcluded: true },
        beta: { isExcluded: false },
      },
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

function appliance(id: string, overrides: Partial<Appliance> = {}): Appliance {
  return {
    id,
    name: `Name ${id}`,
    category: 'Other',
    powerWatts: 10,
    hoursPerDay: 1,
    daysPerPeriod: 1,
    quantity: 1,
    ...overrides,
  };
}

function scenario(id: string, applianceOverrides: Scenario['applianceOverrides']): Scenario {
  return {
    id,
    name: `Scenario ${id}`,
    description: '',
    applianceOverrides,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function dataWith(appliances: readonly Appliance[], scenarios: readonly Scenario[]): PersistedData {
  return { appliances, settings: DEMO_DATA.settings, scenarios, isDemoData: false };
}

/** Integer-like ids in descending order; `JSON.stringify` would list "2" before "10". */
const INTEGER_ID_DATA = dataWith(
  [appliance('10'), appliance('2'), appliance('abc')],
  [scenario('s1', { abc: { quantity: 3 }, '2': { quantity: 2 }, '10': { quantity: 10 } })]
);

describe('buildExportFile (22.1, 22.3, 22.5; design §3.5, §7.7)', () => {
  const file = buildExportFile(CANONICAL_DATA, EXPORTED_AT);

  it('uses the canonical top-level key order', () => {
    expect(Object.keys(file)).toEqual([
      'version',
      'exportedAt',
      'appliances',
      'settings',
      'scenarios',
      'isDemoData',
    ]);
  });

  it('writes the Schema_Version "1.0", copies exportedAt as given and keeps isDemoData', () => {
    expect(file.version).toBe('1.0');
    expect(file.exportedAt).toBe(EXPORTED_AT);
    expect(file.isDemoData).toBe(false);
    expect(
      buildExportFile({ ...CANONICAL_DATA, isDemoData: true }, '2030-01-01T00:00:00+07:00')
    ).toMatchObject({
      isDemoData: true,
      exportedAt: '2030-01-01T00:00:00+07:00',
    });
  });

  it('puts the keys of every record in canonical order', () => {
    expect(Object.keys(file.appliances[0] ?? {})).toEqual(APPLIANCE_KEYS);
    expect(Object.keys(file.settings)).toEqual(SETTINGS_KEYS);
    expect(Object.keys(file.scenarios[0] ?? {})).toEqual(SCENARIO_KEYS);
    expect(Object.keys(file.scenarios[0]?.applianceOverrides.alpha ?? {})).toEqual(OVERRIDE_KEYS);
  });

  it('omits an absent description and never writes null or undefined', () => {
    const fan = file.appliances[1];
    expect(fan).toBeDefined();
    expect(Object.keys(fan ?? {})).toEqual(APPLIANCE_KEYS.slice(0, -1));
    expect(Object.values(file.appliances[0] ?? {})).not.toContain(undefined);
    expect(JSON.stringify(file)).not.toContain('null');
    expect(file.appliances[0]?.description).toBe('Café 😀 \u0000');
  });

  it('keeps the order of Appliances and Scenarios', () => {
    const data = dataWith(
      [appliance('z'), appliance('a'), appliance('m')],
      [scenario('s9', {}), scenario('s1', {})]
    );
    const built = buildExportFile(data, EXPORTED_AT);
    expect(built.appliances.map((item) => item.id)).toEqual(['z', 'a', 'm']);
    expect(built.scenarios.map((item) => item.id)).toEqual(['s9', 's1']);
  });

  it('drops Overrides keyed by an id that matches no Appliance (22.5)', () => {
    const data = dataWith(
      [appliance('a1')],
      [scenario('s1', { a1: { quantity: 2 }, ghost: { quantity: 3 }, other: { isExcluded: true } })]
    );
    expect(buildExportFile(data, EXPORTED_AT).scenarios[0]?.applianceOverrides).toStrictEqual({
      a1: { quantity: 2 },
    });
  });

  it('leaves a Scenario with only orphans with an empty override map', () => {
    const data = dataWith([appliance('a1')], [scenario('s1', { ghost: { quantity: 3 } })]);
    expect(buildExportFile(data, EXPORTED_AT).scenarios[0]?.applianceOverrides).toStrictEqual({});
  });

  it('is deterministic and does not modify its input; frozen input is accepted', () => {
    const before = structuredClone(CANONICAL_DATA);
    const first = buildExportFile(deepFreeze(structuredClone(CANONICAL_DATA)), EXPORTED_AT);
    const second = buildExportFile(CANONICAL_DATA, EXPORTED_AT);
    expect(first).toStrictEqual(second);
    expect(CANONICAL_DATA).toStrictEqual(before);
  });

  it('returns new objects at every level', () => {
    expect(file.appliances[0]).not.toBe(CANONICAL_DATA.appliances[0]);
    expect(file.settings).not.toBe(CANONICAL_DATA.settings);
    expect(file.scenarios[0]).not.toBe(CANONICAL_DATA.scenarios[0]);
    expect(file.scenarios[0]?.applianceOverrides).not.toBe(
      CANONICAL_DATA.scenarios[0]?.applianceOverrides
    );
    expect(file.appliances).not.toBe(CANONICAL_DATA.appliances);
  });

  it('writes empty lists for empty data (22.1)', () => {
    const empty = buildExportFile({ ...DEMO_DATA, appliances: [], scenarios: [] }, EXPORTED_AT);
    expect(empty.appliances).toEqual([]);
    expect(empty.scenarios).toEqual([]);
  });

  it('keeps an exportedAt with a zone designator (22.3)', () => {
    const exportedAt = new Date(Date.UTC(2026, 4, 6, 7, 8, 9)).toISOString();
    expect(exportedAt).toMatch(/Z$/);
    const text = serializeExportFile(buildExportFile(DEMO_DATA, exportedAt));
    expect(validateExportDocument(JSON.parse(text)).isValid).toBe(true);
  });
});

describe('serializeExportFile (22.4, 25.3; design §7.7)', () => {
  it('writes the literal canonical text: two-space indent and a trailing newline', () => {
    expect(serializeExportFile(buildExportFile(CANONICAL_DATA, EXPORTED_AT))).toBe(CANONICAL_TEXT);
  });

  it('equals JSON.stringify(canonical object, null, 2) plus a newline', () => {
    const expected = `${JSON.stringify(CANONICAL_OBJECT, null, 2)}\n`;
    expect(CANONICAL_TEXT).toBe(expected);
    expect(serializeExportFile(buildExportFile(CANONICAL_DATA, EXPORTED_AT))).toBe(expected);
  });

  it('ends with exactly one newline and is UTF-8 safe text', () => {
    const text = serializeExportFile(buildExportFile(CANONICAL_DATA, EXPORTED_AT));
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
    expect(text).toContain('Café 😀');
    expect(text).not.toContain('\\u00e9');
  });

  it('is deterministic: two calls give identical bytes', () => {
    const file = buildExportFile(CANONICAL_DATA, EXPORTED_AT);
    expect(serializeExportFile(file)).toBe(serializeExportFile(file));
    expect(serializeExportFile(buildExportFile(CANONICAL_DATA, EXPORTED_AT))).toBe(
      serializeExportFile(buildExportFile(CANONICAL_DATA, EXPORTED_AT))
    );
  });

  it('does not depend on the key order of its input', () => {
    const scrambled: ExportFile = {
      isDemoData: false,
      scenarios: CANONICAL_DATA.scenarios,
      settings: CANONICAL_DATA.settings,
      appliances: CANONICAL_DATA.appliances,
      exportedAt: EXPORTED_AT,
      version: '1.0',
    };
    expect(serializeExportFile(scrambled)).toBe(CANONICAL_TEXT);
  });

  it('serializes frozen input without modifying it', () => {
    const file = deepFreeze(structuredClone(buildExportFile(CANONICAL_DATA, EXPORTED_AT)));
    expect(serializeExportFile(file)).toBe(CANONICAL_TEXT);
  });

  it('writes empty lists and empty override maps compactly', () => {
    const text = serializeExportFile(
      buildExportFile(dataWith([], [scenario('s1', {})]), EXPORTED_AT)
    );
    expect(text).toContain('"appliances": [],');
    expect(text).toContain('"applianceOverrides": {},');
    const emptyScenarios = serializeExportFile(buildExportFile(dataWith([], []), EXPORTED_AT));
    expect(emptyScenarios).toContain('"scenarios": [],');
    expect(emptyScenarios).toBe(`${JSON.stringify(JSON.parse(emptyScenarios), null, 2)}\n`);
  });

  it('writes numbers as the shortest round-trip decimal and -0 as 0', () => {
    const data = dataWith([appliance('a', { powerWatts: 0.1, hoursPerDay: 0.07, name: 'x' })], []);
    const text = serializeExportFile(buildExportFile(data, EXPORTED_AT));
    expect(text).toContain('"powerWatts": 0.1,');
    expect(text).toContain('"hoursPerDay": 0.07,');
    const zero = buildExportFile(
      { ...data, settings: { ...data.settings, tariffPerKwh: -0 } },
      EXPORTED_AT
    );
    expect(serializeExportFile(zero)).toContain('"tariffPerKwh": 0,');
  });

  it('lists the override map in Appliance order, including integer-like ids (3.5)', () => {
    const text = serializeExportFile(buildExportFile(INTEGER_ID_DATA, EXPORTED_AT));
    // Within the single scenario the override members are indented by 8 spaces.
    const overrideKeys = [...text.matchAll(/^ {8}"([^"]+)": \{$/gm)].map((match) => match[1]);
    expect(overrideKeys).toEqual(['10', '2', 'abc']);
    const applianceIds = [...text.matchAll(/^ {6}"id": "([^"]+)",$/gm)].map((match) => match[1]);
    expect(applianceIds).toEqual(['10', '2', 'abc', 's1']);
    // A plain JSON.stringify would list the integer-like keys first, in numeric order.
    expect(Object.keys(INTEGER_ID_DATA.scenarios[0]?.applianceOverrides ?? {})).toEqual([
      '2',
      '10',
      'abc',
    ]);
    const parsed: unknown = JSON.parse(text);
    expect(validateExportDocument(parsed).isValid).toBe(true);
  });

  it('writes no override of an id that matches no Appliance, even in a hand-made file (22.5)', () => {
    const file: ExportFile = {
      ...buildExportFile(dataWith([appliance('a1')], []), EXPORTED_AT),
      scenarios: [scenario('s1', { a1: { quantity: 2 }, ghost: { quantity: 9 } })],
    };
    const text = serializeExportFile(file);
    expect(text).toContain('"a1"');
    expect(text).not.toContain('ghost');
  });

  it('writes an Appliance with a repeated id once and ignores inherited property names', () => {
    const file: ExportFile = {
      ...buildExportFile(DEMO_DATA, EXPORTED_AT),
      appliances: [appliance('a1'), appliance('a1'), appliance('toString'), appliance('valueOf')],
      scenarios: [scenario('s1', { a1: { quantity: 2 } })],
    };
    const text = serializeExportFile(file);
    expect(text.match(/"a1": \{/g)).toHaveLength(1);
    expect(text).not.toContain('"toString": {');
    expect(text).not.toContain('"valueOf": {');
  });

  it('writes each override field only when present', () => {
    const overrides: readonly ApplianceOverride[] = [
      { hoursPerDay: 2 },
      { daysPerPeriod: 3 },
      { quantity: 4 },
      { isExcluded: false },
      {},
    ];
    overrides.forEach((override) => {
      const data = dataWith([appliance('a1')], [scenario('s1', { a1: override })]);
      const text = serializeExportFile(buildExportFile(data, EXPORTED_AT));
      const result = validateExportDocument(JSON.parse(text));
      expect(result.isValid && result.value.scenarios[0]?.applianceOverrides).toStrictEqual({
        a1: override,
      });
    });
  });

  it('round trips the Demo_Data through the Importer', () => {
    const text = serializeExportFile(buildExportFile(DEMO_DATA, EXPORTED_AT));
    const result = validateExportDocument(JSON.parse(text));
    expect(result.isValid && result.value).toStrictEqual(DEMO_DATA);
  });
});

describe('exportFileName (22.2; DP-18)', () => {
  it.each([
    [new Date(2026, 0, 5, 23, 59), 'plugwise-2026-01-05.json'],
    [new Date(2026, 11, 31, 0, 1), 'plugwise-2026-12-31.json'],
    [new Date(2025, 0, 31, 12, 0), 'plugwise-2025-01-31.json'],
    [new Date(2028, 1, 29, 8, 30), 'plugwise-2028-02-29.json'],
    [new Date(2027, 2, 1, 0, 0, 0), 'plugwise-2027-03-01.json'],
    [new Date(2026, 8, 9, 23, 59, 59, 999), 'plugwise-2026-09-09.json'],
    [new Date(2030, 0, 1, 0, 0, 0, 0), 'plugwise-2030-01-01.json'],
    [new Date(2029, 11, 31, 23, 59, 59, 999), 'plugwise-2029-12-31.json'],
  ])('names the file after the LOCAL date of %s', (date, expected) => {
    expect(exportFileName(date)).toBe(expected);
  });

  it('pads the year to four digits', () => {
    const date = new Date(2000, 5, 15);
    date.setFullYear(5);
    expect(exportFileName(date)).toBe('plugwise-0005-06-15.json');
    expect(exportFileName(new Date(999, 0, 1))).toBe('plugwise-0999-01-01.json');
  });

  it('always has the shape plugwise-YYYY-MM-DD.json', () => {
    for (let month = 0; month < 12; month += 1) {
      expect(exportFileName(new Date(2026, month, 28, 12))).toMatch(
        /^plugwise-\d{4}-\d{2}-\d{2}\.json$/
      );
    }
  });

  it('does not change the Date it is given', () => {
    const date = new Date(2026, 0, 5, 23, 59);
    const time = date.getTime();
    exportFileName(date);
    expect(date.getTime()).toBe(time);
  });
});

describe('copy helpers (design §3.5)', () => {
  it('copyAppliance returns a new object and omits an absent or undefined description', () => {
    const source = appliance('a1', { description: 'Note' });
    const copy = copyAppliance(source);
    expect(copy).toStrictEqual(source);
    expect(copy).not.toBe(source);
    const withoutDescription = appliance('a2');
    Reflect.set(withoutDescription, 'description', undefined);
    expect(Object.keys(copyAppliance(withoutDescription))).toEqual(APPLIANCE_KEYS.slice(0, -1));
    expect(Object.keys(copyAppliance(appliance('a3', { description: '' })))).toEqual(
      APPLIANCE_KEYS
    );
  });

  it('a later change of the source does not change the copy', () => {
    const source = { ...appliance('a1', { description: 'Note' }) };
    const copy = copyAppliance(source);
    Reflect.set(source, 'name', 'changed');
    Reflect.set(source, 'description', 'changed');
    expect(copy.name).toBe('Name a1');
    expect(copy.description).toBe('Note');
  });

  it('copySettings returns a new object in canonical order', () => {
    const source = { ...DEMO_DATA.settings };
    const copy = copySettings(source);
    expect(copy).toStrictEqual(source);
    expect(copy).not.toBe(source);
    expect(Object.keys(copy)).toEqual(SETTINGS_KEYS);
    Reflect.set(source, 'tariffPerKwh', 1);
    expect(copy.tariffPerKwh).toBe(1500);
  });

  it('copyOverride keeps canonical order and leaves out absent or undefined fields', () => {
    const source: ApplianceOverride = { isExcluded: true, quantity: 2, hoursPerDay: 1 };
    const copy = copyOverride(source);
    expect(Object.keys(copy)).toEqual(['hoursPerDay', 'quantity', 'isExcluded']);
    expect(copy).not.toBe(source);
    const withUndefined = {};
    Reflect.set(withUndefined, 'hoursPerDay', undefined);
    Reflect.set(withUndefined, 'daysPerPeriod', 5);
    Reflect.set(withUndefined, 'quantity', undefined);
    Reflect.set(withUndefined, 'isExcluded', undefined);
    expect(copyOverride(withUndefined)).toStrictEqual({ daysPerPeriod: 5 });
    expect(copyOverride({})).toStrictEqual({});
    Reflect.set(source, 'quantity', 99);
    expect(copy.quantity).toBe(2);
  });

  it('copyOverrideMap follows the Appliance order and drops orphans without keepOrphans', () => {
    const appliances = [appliance('b'), appliance('a'), appliance('c')];
    const overrides = { c: { quantity: 3 }, ghost: { quantity: 9 }, a: { quantity: 1 } };
    const dropped = copyOverrideMap(overrides, appliances, false);
    expect(Object.keys(dropped)).toEqual(['a', 'c']);
    expect(dropped.a).not.toBe(overrides.a);
  });

  it('copyOverrideMap keeps orphans after the known ids, in their own order, with keepOrphans (DP-12)', () => {
    const appliances = [appliance('b'), appliance('a')];
    const overrides = {
      z: { quantity: 9 },
      a: { quantity: 1 },
      y: { quantity: 8 },
      b: { quantity: 2 },
    };
    expect(Object.keys(copyOverrideMap(overrides, appliances, true))).toEqual(['b', 'a', 'z', 'y']);
  });

  it('copyOverrideMap ignores inherited names and repeated Appliance ids', () => {
    const appliances = [appliance('a'), appliance('a'), appliance('toString')];
    const copy = copyOverrideMap({ a: { quantity: 1 } }, appliances, false);
    expect(Object.keys(copy)).toEqual(['a']);
    expect(copyOverrideMap({}, appliances, true)).toStrictEqual({});
  });

  it('copyScenario copies every field and passes keepOrphans on', () => {
    const source = scenario('s1', { a: { quantity: 1 }, ghost: { quantity: 2 } });
    const appliances = [appliance('a')];
    const dropped = copyScenario(source, appliances, false);
    const kept = copyScenario(source, appliances, true);
    expect(Object.keys(dropped)).toEqual(SCENARIO_KEYS);
    expect(Object.keys(dropped.applianceOverrides)).toEqual(['a']);
    expect(Object.keys(kept.applianceOverrides)).toEqual(['a', 'ghost']);
    expect(dropped).not.toBe(source);
    expect(dropped.applianceOverrides).not.toBe(source.applianceOverrides);
    expect(kept.name).toBe(source.name);
    expect(kept.createdAt).toBe(source.createdAt);
  });
});

describe('buildSnapshot and serializeSnapshot (20.2; design §7.2, §7.3; DP-12)', () => {
  const withOrphans = dataWith(
    [appliance('a2'), appliance('a1')],
    [
      scenario('s1', {
        zz: { quantity: 9 },
        a1: { quantity: 1 },
        a2: { isExcluded: true },
        yy: { quantity: 8 },
      }),
    ]
  );

  it('uses the canonical key order: version, lastModified, then the data fields', () => {
    expect(Object.keys(buildSnapshot(CANONICAL_DATA, LAST_MODIFIED))).toEqual([
      'version',
      'lastModified',
      'appliances',
      'settings',
      'scenarios',
      'isDemoData',
    ]);
  });

  it('writes version "1.0" and the given lastModified string', () => {
    const snapshot = buildSnapshot(CANONICAL_DATA, LAST_MODIFIED);
    expect(snapshot.version).toBe('1.0');
    expect(snapshot.lastModified).toBe(LAST_MODIFIED);
    expect(snapshot.isDemoData).toBe(false);
  });

  it('puts every record in canonical key order and omits an absent description', () => {
    const snapshot = buildSnapshot(CANONICAL_DATA, LAST_MODIFIED);
    expect(Object.keys(snapshot.appliances[0] ?? {})).toEqual(APPLIANCE_KEYS);
    expect(Object.keys(snapshot.appliances[1] ?? {})).toEqual(APPLIANCE_KEYS.slice(0, -1));
    expect(Object.keys(snapshot.settings)).toEqual(SETTINGS_KEYS);
    expect(Object.keys(snapshot.scenarios[0] ?? {})).toEqual(SCENARIO_KEYS);
    expect(Object.keys(snapshot.scenarios[0]?.applianceOverrides.alpha ?? {})).toEqual(
      OVERRIDE_KEYS
    );
  });

  it('keeps orphan overrides, after the known ids in their own order (DP-12)', () => {
    const snapshot = buildSnapshot(withOrphans, LAST_MODIFIED);
    expect(Object.keys(snapshot.scenarios[0]?.applianceOverrides ?? {})).toEqual([
      'a2',
      'a1',
      'zz',
      'yy',
    ]);
  });

  it('returns new objects and does not modify frozen input; two calls are identical', () => {
    const frozen = deepFreeze(structuredClone(withOrphans));
    const first = buildSnapshot(frozen, LAST_MODIFIED);
    expect(first).toStrictEqual(buildSnapshot(withOrphans, LAST_MODIFIED));
    expect(first.appliances[0]).not.toBe(frozen.appliances[0]);
    expect(first.settings).not.toBe(frozen.settings);
    expect(first.scenarios[0]?.applianceOverrides).not.toBe(
      frozen.scenarios[0]?.applianceOverrides
    );
  });

  it('a later change of the source data does not change the snapshot', () => {
    const source = structuredClone(CANONICAL_DATA);
    const snapshot = buildSnapshot(source, LAST_MODIFIED);
    Reflect.set(source.settings, 'tariffPerKwh', 1);
    Reflect.set(source.appliances[0] ?? {}, 'name', 'changed');
    expect(snapshot.settings.tariffPerKwh).toBe(1500.5);
    expect(snapshot.appliances[0]?.name).toBe('AC');
  });

  it('serializes as compact JSON without indentation or a trailing newline', () => {
    const snapshot = buildSnapshot(CANONICAL_DATA, LAST_MODIFIED);
    const text = serializeSnapshot(snapshot);
    expect(text).toBe(JSON.stringify(snapshot));
    expect(text).not.toContain('\n');
    expect(text).not.toContain(': ');
    expect(
      text.startsWith('{"version":"1.0","lastModified":"2026-03-04T05:06:07.123Z","appliances":[')
    ).toBe(true);
    expect(text.endsWith('"isDemoData":false}')).toBe(true);
  });

  it('is deterministic', () => {
    const first = serializeSnapshot(buildSnapshot(withOrphans, LAST_MODIFIED));
    const second = serializeSnapshot(buildSnapshot(withOrphans, LAST_MODIFIED));
    expect(second).toBe(first);
  });

  it('round trips through JSON.parse and validateSnapshot, orphans included', () => {
    for (const data of [CANONICAL_DATA, withOrphans, INTEGER_ID_DATA, DEMO_DATA]) {
      const text = serializeSnapshot(buildSnapshot(data, LAST_MODIFIED));
      const result = validateSnapshot(JSON.parse(text));
      expect(result.isValid).toBe(true);
      expect(result.isValid && result.value).toStrictEqual({
        version: '1.0',
        lastModified: LAST_MODIFIED,
        ...data,
      });
    }
  });

  it('lists integer-like override ids in the order JSON.stringify gives (numeric first)', () => {
    const text = serializeSnapshot(buildSnapshot(INTEGER_ID_DATA, LAST_MODIFIED));
    expect(text).toContain('"applianceOverrides":{"2":{"quantity":2},"10":{"quantity":10},"abc"');
  });
});
