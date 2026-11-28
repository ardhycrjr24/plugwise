import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COPY_SUFFIX,
  FORBIDDEN_ID_NAMES,
  ID_PATTERN,
  collectTakenApplianceIds,
  createAppliance,
  createDuplicateName,
  createScenario,
  generateUniqueId,
  isValidId,
} from '@/domain/factories';
import * as factoriesIndex from '@/domain/factories';
import * as modelsIndex from '@/domain/models';
import {
  APPLIANCE_CATEGORIES,
  DEMO_DATA,
  MAX_APPLIANCES,
  MAX_APPLIANCE_ENERGY_KWH,
  MAX_BILLING_PERIOD_DAYS,
  MAX_COST_IDR,
  MAX_DESCRIPTION_LENGTH,
  MAX_ENERGY_KWH,
  MAX_FRACTION_DIGITS_HOURS,
  MAX_FRACTION_DIGITS_POWER,
  MAX_FRACTION_DIGITS_TARIFF,
  MAX_HOURS_PER_DAY,
  MAX_IMPORT_FILE_BYTES,
  MAX_NAME_LENGTH,
  MAX_POWER_WATTS,
  MAX_QUANTITY,
  MAX_SCENARIOS,
  MAX_TARIFF_PER_KWH,
  MIN_APPLIANCE_ENERGY_KWH,
  MIN_BILLING_PERIOD_DAYS,
  MIN_HOURS_PER_DAY,
  MIN_POWER_WATTS,
  MIN_QUANTITY,
  MIN_TARIFF_PER_KWH,
  SCHEMA_VERSION,
  SUPPORTED_CURRENCY,
  isOutOfRange,
  type Appliance,
  type OutOfRangeResult,
  type Scenario,
} from '@/domain/models';
import { codePointLength, isWhitespaceOnly } from '@/domain/validation/text';
import { createId } from '@/lib/id';
import {
  exactApplianceEnergyKwh,
  exactCompare,
  exactFromString,
} from '../../support/exact-decimal';
import { PROPERTY_NUM_RUNS, arbName } from '../../support/arbitraries';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const baseFields = {
  name: 'Fan',
  category: 'Cooling',
  powerWatts: 40,
  hoursPerDay: 5,
  daysPerPeriod: 30,
  quantity: 2,
} as const;

function sequence(...ids: string[]): () => string {
  let index = 0;
  return () => {
    const id = ids[index];
    index += 1;
    if (id === undefined) throw new Error('newId sequence exhausted');
    return id;
  };
}

function applianceWithId(id: string): Appliance {
  return { ...baseFields, id };
}

describe('limit constants (design 3.1, requirement 39.1)', () => {
  it('has the documented value for every constant', () => {
    expect(MAX_APPLIANCES).toBe(200);
    expect(MAX_SCENARIOS).toBe(50);
    expect(MAX_NAME_LENGTH).toBe(100);
    expect(MAX_DESCRIPTION_LENGTH).toBe(500);
    expect(MIN_POWER_WATTS).toBe(0.1);
    expect(MAX_POWER_WATTS).toBe(50_000);
    expect(MIN_HOURS_PER_DAY).toBe(0.01);
    expect(MAX_HOURS_PER_DAY).toBe(24);
    expect(MAX_FRACTION_DIGITS_POWER).toBe(2);
    expect(MAX_FRACTION_DIGITS_HOURS).toBe(2);
    expect(MAX_FRACTION_DIGITS_TARIFF).toBe(2);
    expect(MIN_QUANTITY).toBe(1);
    expect(MAX_QUANTITY).toBe(100);
    expect(MIN_BILLING_PERIOD_DAYS).toBe(1);
    expect(MAX_BILLING_PERIOD_DAYS).toBe(366);
    expect(MIN_TARIFF_PER_KWH).toBe(0);
    expect(MAX_TARIFF_PER_KWH).toBe(100_000);
    expect(MIN_APPLIANCE_ENERGY_KWH).toBe(0.000001);
    expect(MAX_ENERGY_KWH).toBe(1_000_000_000);
    expect(MAX_COST_IDR).toBe(1_000_000_000_000);
    expect(MAX_APPLIANCE_ENERGY_KWH).toBe(43_920_000);
    expect(MAX_IMPORT_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_IMPORT_FILE_BYTES).toBe(5_242_880);
    expect(SCHEMA_VERSION).toBe('1.0');
    expect(SUPPORTED_CURRENCY).toBe('IDR');
  });

  it('derives the maximum appliance energy from the input maxima (6.15)', () => {
    const derived = exactApplianceEnergyKwh({
      powerWatts: MAX_POWER_WATTS,
      hoursPerDay: MAX_HOURS_PER_DAY,
      daysPerPeriod: MAX_BILLING_PERIOD_DAYS,
      quantity: MAX_QUANTITY,
    });
    expect(exactCompare(derived, exactFromString('43920000'))).toBe(0);
    expect(MAX_APPLIANCE_ENERGY_KWH).toBe((50_000 * 24 * 366 * 100) / 1000);
    expect(MAX_APPLIANCE_ENERGY_KWH).toBe(43_920_000);
  });

  it('derives the minimum appliance energy from the input minima (6.15)', () => {
    const derived = exactApplianceEnergyKwh({
      powerWatts: MIN_POWER_WATTS,
      hoursPerDay: MIN_HOURS_PER_DAY,
      daysPerPeriod: MIN_BILLING_PERIOD_DAYS,
      quantity: MIN_QUANTITY,
    });
    expect(exactCompare(derived, exactFromString('0.000001'))).toBe(0);
    expect(MIN_APPLIANCE_ENERGY_KWH).toBe(1e-6);
  });

  it('keeps the smallest and largest appliance energy inside the total energy limit', () => {
    expect(MAX_APPLIANCE_ENERGY_KWH).toBeLessThan(MAX_ENERGY_KWH);
    expect(MIN_APPLIANCE_ENERGY_KWH).toBeGreaterThan(0);
  });
});

describe('models', () => {
  it('lists the six categories in design order', () => {
    expect(APPLIANCE_CATEGORIES).toEqual([
      'Cooling',
      'Computing',
      'Lighting',
      'Kitchen',
      'Entertainment',
      'Other',
    ]);
  });

  it('defines the demo data of 26.3 with fixed ids', () => {
    expect(DEMO_DATA.isDemoData).toBe(true);
    expect(DEMO_DATA.scenarios).toEqual([]);
    expect(DEMO_DATA.settings).toEqual({
      tariffPerKwh: 1500,
      currency: 'IDR',
      billingPeriodDays: 30,
      isExampleTariff: true,
    });
    expect(DEMO_DATA.appliances.map((appliance) => appliance.id)).toEqual([
      'demo-ac',
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(DEMO_DATA.appliances.map((a) => [a.name, a.category, a.powerWatts])).toEqual([
      ['AC', 'Cooling', 500],
      ['Laptop', 'Computing', 65],
      ['LED lamp', 'Lighting', 10],
    ]);
    for (const appliance of DEMO_DATA.appliances) {
      expect(isValidId(appliance.id)).toBe(true);
      expect(appliance.daysPerPeriod).toBe(30);
      expect(appliance.quantity).toBe(1);
    }
  });

  it('isOutOfRange tells an OutOfRangeResult from a number and null', () => {
    const outOfRange: OutOfRangeResult = {
      kind: 'outOfRange',
      limit: 'maxEnergyKwh',
      field: 'totalEnergyKwh',
    };
    expect(isOutOfRange(outOfRange)).toBe(true);
    expect(isOutOfRange(0)).toBe(false);
    expect(isOutOfRange(12.5)).toBe(false);
    expect(isOutOfRange(null)).toBe(false);
  });

  it('re-exports the public runtime names from the barrels', () => {
    expect(Object.keys(modelsIndex).sort()).toEqual(
      [
        'APPLIANCE_CATEGORIES',
        'DEMO_DATA',
        'MAX_APPLIANCES',
        'MAX_APPLIANCE_ENERGY_KWH',
        'MAX_BILLING_PERIOD_DAYS',
        'MAX_COST_IDR',
        'MAX_DESCRIPTION_LENGTH',
        'MAX_ENERGY_KWH',
        'MAX_FRACTION_DIGITS_HOURS',
        'MAX_FRACTION_DIGITS_POWER',
        'MAX_FRACTION_DIGITS_TARIFF',
        'MAX_HOURS_PER_DAY',
        'MAX_IMPORT_FILE_BYTES',
        'MAX_NAME_LENGTH',
        'MAX_POWER_WATTS',
        'MAX_QUANTITY',
        'MAX_SCENARIOS',
        'MAX_TARIFF_PER_KWH',
        'MIN_APPLIANCE_ENERGY_KWH',
        'MIN_BILLING_PERIOD_DAYS',
        'MIN_HOURS_PER_DAY',
        'MIN_POWER_WATTS',
        'MIN_QUANTITY',
        'MIN_TARIFF_PER_KWH',
        'OVERRIDABLE_FIELDS',
        'SCHEMA_VERSION',
        'SUPPORTED_CURRENCY',
        'isOutOfRange',
      ].sort()
    );
    expect(Object.keys(factoriesIndex).sort()).toEqual(
      [
        'COPY_SUFFIX',
        'FORBIDDEN_ID_NAMES',
        'ID_PATTERN',
        'collectTakenApplianceIds',
        'createAppliance',
        'createDuplicateName',
        'createScenario',
        'generateUniqueId',
        'isValidId',
      ].sort()
    );
  });
});

describe('createId (design 3.9, DP-10)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns a UUID v4 from the native path', () => {
    expect(typeof crypto.randomUUID).toBe('function');
    expect(createId()).toMatch(UUID_V4);
  });

  it('builds an RFC 4122 v4 UUID when crypto.randomUUID is missing', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    expect(typeof crypto.randomUUID).toBe('undefined');
    for (let index = 0; index < 200; index += 1) {
      const id = createId();
      expect(id).toMatch(UUID_V4);
      expect(id).toHaveLength(36);
    }
  });

  it('formats the fallback from the random bytes it is given', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0xff);
        return bytes;
      },
    });
    expect(createId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0);
        return bytes;
      },
    });
    expect(createId()).toBe('00000000-0000-4000-8000-000000000000');
  });

  it('produces no collisions over several thousand ids on either path', () => {
    const native = new Set(Array.from({ length: 3000 }, () => createId()));
    expect(native.size).toBe(3000);
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
    const fallback = new Set(Array.from({ length: 3000 }, () => createId()));
    expect(fallback.size).toBe(3000);
  });

  it('produces ids accepted by isValidId', () => {
    expect(isValidId(createId())).toBe(true);
  });
});

describe('isValidId and ID_PATTERN', () => {
  it('accepts ids of 1 to 100 allowed characters', () => {
    expect(isValidId('a')).toBe(true);
    expect(isValidId('a'.repeat(100))).toBe(true);
    expect(isValidId('demo-led-lamp')).toBe(true);
    expect(isValidId('A_b-9')).toBe(true);
    expect(isValidId('12')).toBe(true);
    expect(ID_PATTERN.test('12')).toBe(true);
  });

  it('rejects empty, too long and badly formed ids', () => {
    expect(isValidId('')).toBe(false);
    expect(isValidId('a'.repeat(101))).toBe(false);
    for (const bad of ['a b', ' a', 'a\n', 'a.b', 'a/b', 'a\\b', 'é', 'id😀', '日本']) {
      expect(isValidId(bad)).toBe(false);
    }
  });

  it('rejects the forbidden names although they match the pattern', () => {
    expect(FORBIDDEN_ID_NAMES).toEqual(['__proto__', 'constructor', 'prototype']);
    for (const name of FORBIDDEN_ID_NAMES) {
      expect(ID_PATTERN.test(name)).toBe(true);
      expect(isValidId(name)).toBe(false);
    }
  });
});

describe('generateUniqueId', () => {
  it('returns the first candidate when it is free', () => {
    expect(generateUniqueId(sequence('a', 'b'), new Set(['x']))).toBe('a');
  });

  it('skips candidates that are already taken', () => {
    expect(generateUniqueId(sequence('a', 'b', 'c'), new Set(['a', 'b']))).toBe('c');
  });

  it('survives a long run of collisions', () => {
    let calls = 0;
    const newId = (): string => {
      calls += 1;
      return calls <= 5000 ? 'a' : 'b';
    };
    expect(generateUniqueId(newId, new Set(['a']))).toBe('b');
    expect(calls).toBe(5001);
  });
});

describe('collectTakenApplianceIds (1.4, 4.2)', () => {
  it('unites appliance ids, every scenario override key and every working override key', () => {
    const scenarios: Scenario[] = [
      {
        id: 's1',
        name: 'One',
        description: '',
        applianceOverrides: { ovA: { quantity: 2 }, ovB: { isExcluded: true } },
        createdAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 's2',
        name: 'Two',
        description: '',
        applianceOverrides: { ovC: { hoursPerDay: 1 } },
        createdAt: '2025-01-01T00:00:00.000Z',
      },
    ];
    const taken = collectTakenApplianceIds(
      [applianceWithId('a1'), applianceWithId('a2')],
      scenarios,
      { work1: { daysPerPeriod: 3 } }
    );
    expect([...taken].sort()).toEqual(['a1', 'a2', 'ovA', 'ovB', 'ovC', 'work1']);
    expect(taken.has('s1')).toBe(false);
  });

  it('returns an empty set for empty inputs', () => {
    expect(collectTakenApplianceIds([], [], {}).size).toBe(0);
  });
});

describe('createAppliance', () => {
  it('uses the injected id and keeps every field', () => {
    const created = createAppliance(baseFields, new Set(), sequence('fixed-id'));
    expect(created).toEqual({ ...baseFields, id: 'fixed-id' });
  });

  it('adds no description key when the fields have none', () => {
    const created = createAppliance(baseFields, new Set(), sequence('x'));
    expect('description' in created).toBe(false);
  });

  it('passes a description through', () => {
    const created = createAppliance(
      { ...baseFields, description: 'Desk' },
      new Set(),
      sequence('x')
    );
    expect(created.description).toBe('Desk');
  });

  it('skips an id used by an existing appliance', () => {
    const taken = collectTakenApplianceIds([applianceWithId('dup')], [], {});
    expect(createAppliance(baseFields, taken, sequence('dup', 'fresh')).id).toBe('fresh');
  });

  it('skips an id used as an override key in a scenario', () => {
    const scenario: Scenario = {
      id: 's',
      name: 'S',
      description: '',
      applianceOverrides: { ghost: { quantity: 1 } },
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    const taken = collectTakenApplianceIds([], [scenario], {});
    expect(createAppliance(baseFields, taken, sequence('ghost', 'fresh')).id).toBe('fresh');
  });

  it('skips an id used as a working scenario override key', () => {
    const taken = collectTakenApplianceIds([], [], { ghost: { isExcluded: true } });
    expect(createAppliance(baseFields, taken, sequence('ghost', 'fresh')).id).toBe('fresh');
  });

  it('does not mutate its inputs', () => {
    const fields = { ...baseFields };
    const taken = new Set(['a']);
    const created = createAppliance(fields, taken, sequence('b'));
    expect(fields).toEqual(baseFields);
    expect('id' in fields).toBe(false);
    expect([...taken]).toEqual(['a']);
    expect(created).not.toBe(fields);
  });
});

describe('createScenario', () => {
  const now = (): Date => new Date('2025-03-04T05:06:07.089Z');

  it('uses the injected id and clock, and starts with no overrides', () => {
    const created = createScenario(
      { name: 'Night', description: 'Less AC' },
      new Set(),
      sequence('scn-1'),
      now
    );
    expect(created).toEqual({
      id: 'scn-1',
      name: 'Night',
      description: 'Less AC',
      applianceOverrides: {},
      createdAt: '2025-03-04T05:06:07.089Z',
    });
    expect(created.createdAt).toMatch(/Z$/);
  });

  it('keeps an empty description as an empty string', () => {
    const created = createScenario({ name: 'N', description: '' }, new Set(), sequence('s'), now);
    expect(created.description).toBe('');
  });

  it('skips taken scenario ids without changing the taken set', () => {
    const taken = new Set(['s1', 's2']);
    const created = createScenario(
      { name: 'N', description: '' },
      taken,
      sequence('s1', 's2', 's3'),
      now
    );
    expect(created.id).toBe('s3');
    expect([...taken]).toEqual(['s1', 's2']);
  });
});

describe('createDuplicateName (4.3, A-14)', () => {
  it('appends " (copy)"', () => {
    expect(COPY_SUFFIX).toBe(' (copy)');
    expect(createDuplicateName('X')).toBe('X (copy)');
  });

  it('stacks the suffix when a copy is duplicated (DP-33)', () => {
    expect(createDuplicateName(createDuplicateName('X'))).toBe('X (copy) (copy)');
  });

  it('keeps a source of 93 code points whole (result is exactly 100)', () => {
    const source = 'a'.repeat(93);
    const result = createDuplicateName(source);
    expect(result).toBe(`${source} (copy)`);
    expect(codePointLength(result)).toBe(100);
  });

  it('truncates a source of 94 code points to 93', () => {
    const result = createDuplicateName('a'.repeat(94));
    expect(result).toBe(`${'a'.repeat(93)} (copy)`);
    expect(codePointLength(result)).toBe(100);
  });

  it('truncates a source of 100 code points to 93', () => {
    const result = createDuplicateName('b'.repeat(100));
    expect(result).toBe(`${'b'.repeat(93)} (copy)`);
  });

  it('never splits a surrogate pair at the boundary', () => {
    for (const length of [92, 93, 94, 99, 100]) {
      const result = createDuplicateName('😀'.repeat(length));
      expect(result).not.toMatch(LONE_SURROGATE);
      expect(codePointLength(result)).toBeLessThanOrEqual(MAX_NAME_LENGTH);
    }
    expect(createDuplicateName('😀'.repeat(100))).toBe(`${'😀'.repeat(93)} (copy)`);
    // An emoji straddling the cut: 92 ASCII then an emoji at code point 93.
    const straddle = `${'a'.repeat(92)}😀${'b'.repeat(7)}`;
    expect(createDuplicateName(straddle)).toBe(`${'a'.repeat(92)}😀 (copy)`);
  });

  it('Property 13: Duplicate names keep the suffix within the limit', () => {
    // Feature: plugwise, Property 13: Duplicate names keep the suffix within the limit
    // Validates: Requirements 4.3
    const suffixLength = codePointLength(COPY_SUFFIX);
    const keptLength = MAX_NAME_LENGTH - suffixLength;
    let runs = 0;
    fc.assert(
      fc.property(arbName, (source) => {
        runs += 1;
        const sourcePoints = Array.from(source);
        const keptPoints = sourcePoints.slice(0, Math.min(sourcePoints.length, keptLength));

        let current = source;
        for (let round = 0; round < 3; round += 1) {
          const previousPoints = Array.from(current);
          const duplicate = createDuplicateName(current);
          const expectedPrefix = previousPoints
            .slice(0, Math.min(previousPoints.length, keptLength))
            .join('');

          expect(duplicate.endsWith(COPY_SUFFIX)).toBe(true);
          expect(codePointLength(duplicate)).toBeLessThanOrEqual(MAX_NAME_LENGTH);
          expect(duplicate).not.toMatch(LONE_SURROGATE);
          expect(duplicate.startsWith(expectedPrefix)).toBe(true);
          expect(isWhitespaceOnly(duplicate)).toBe(false);
          if (previousPoints.length > keptLength) {
            expect(codePointLength(duplicate)).toBe(MAX_NAME_LENGTH);
          } else {
            expect(duplicate).toBe(current + COPY_SUFFIX);
          }
          current = duplicate;
        }
        expect(createDuplicateName(source).startsWith(keptPoints.join(''))).toBe(true);
      }),
      { numRuns: 100 }
    );
    expect(PROPERTY_NUM_RUNS).toBe(100);
    expect(runs).toBeGreaterThanOrEqual(100);
  });
});
