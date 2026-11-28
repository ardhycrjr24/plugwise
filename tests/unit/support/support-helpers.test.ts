import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ID_PATTERN, isValidId } from '@/domain/factories/id-format';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { APPLIANCE_CATEGORIES } from '@/domain/models/appliance';
import {
  MAX_APPLIANCES,
  MAX_BILLING_PERIOD_DAYS,
  MAX_DESCRIPTION_LENGTH,
  MAX_HOURS_PER_DAY,
  MAX_NAME_LENGTH,
  MAX_POWER_WATTS,
  MAX_QUANTITY,
  MAX_SCENARIOS,
  MAX_TARIFF_PER_KWH,
  MIN_HOURS_PER_DAY,
  MIN_POWER_WATTS,
} from '@/domain/models/limits';
import { OVERRIDABLE_FIELDS } from '@/domain/models/scenario';

import {
  PROPERTY_NUM_RUNS,
  arbAppliance,
  arbApplianceList,
  arbBillingPeriodDays,
  arbDaysPerPeriod,
  arbDecimalText,
  arbHoursPerDay,
  arbInvalidValue,
  arbName,
  arbOverride,
  arbOverrideMap,
  arbOverrideMapWithOrphans,
  arbPersistedData,
  arbPowerWatts,
  arbQuantity,
  arbSimulatorCommand,
  arbSimulatorCommandSpec,
  arbTariff,
  arbText,
  arbValidDecimalText,
  decimalTextMutations,
  invalidValueCategories,
  type InvalidValueField,
  type SimulatorCommandSpec,
} from '../../support/arbitraries';
import {
  distanceToRoundingBoundary,
  exactAbs,
  exactAdd,
  exactApplianceEnergyKwh,
  exactCompare,
  exactCost,
  exactFromNumber,
  exactFromString,
  exactMultiply,
  exactSubtract,
  exactSum,
  formatExactCost,
  formatExactEnergy,
  isWithinRoundingWindow,
  roundHalfExpand,
  type ExactDecimal,
} from '../../support/exact-decimal';
import {
  MemoryStorage,
  createSpyStorage,
  createThrowingStorage,
  type StorageLike,
} from '../../support/memory-storage';
import {
  differenceTolerance,
  expectDifferenceClose,
  expectPercentClose,
  expectReferenceClose,
  expectValueClose,
  percentTolerance,
  valueTolerance,
} from '../../support/tolerance';

const SEED = 20240607;

/** Deterministic sample so rare categories are asserted without flakiness. */
function sample<T>(arbitrary: fc.Arbitrary<T>, numRuns = 300): T[] {
  return fc.sample(arbitrary, { numRuns, seed: SEED });
}

function decimalPlaces(value: number): number {
  const text = String(value);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

function toNumber(value: ExactDecimal): number {
  return Number(value.units) / 10 ** value.scale;
}

describe('tolerance helpers (design §4.5)', () => {
  it('computes the documented tolerance formulas', () => {
    expect(valueTolerance(-200)).toBeCloseTo(2e-11, 20);
    expect(valueTolerance(0)).toBe(0);
    expect(differenceTolerance(-8e8, 3)).toBeCloseTo(8e-5, 15);
    expect(percentTolerance(2, 6)).toBeCloseTo((1e-11 * 8) / 2, 20);
    expect(percentTolerance(-2, -6)).toBeCloseTo((1e-11 * 8) / 2, 20);
  });

  it('expectValueClose accepts values within 1e-13 × |expected| and rejects others', () => {
    expect(() => expectValueClose(1000 + 0.9e-10, 1000)).not.toThrow();
    expect(() => expectValueClose(-1000 - 0.9e-10, -1000)).not.toThrow();
    expect(() => expectValueClose(1000 + 1.5e-10, 1000)).toThrow();
    expect(() => expectValueClose(Number.NaN, 1)).toThrow();
    expect(() => expectValueClose(Number.POSITIVE_INFINITY, 1)).toThrow();
  });

  it('expectValueClose requires exact equality when expected is 0', () => {
    expect(() => expectValueClose(0, 0)).not.toThrow();
    expect(() => expectValueClose(-0, 0)).not.toThrow();
    expect(() => expectValueClose(1e-300, 0)).toThrow();
  });

  it('expectDifferenceClose scales with max(|B|, |S|), not with the difference', () => {
    // Baseline 8e8: the window is 8e-5 even though the difference itself is 0.005.
    expect(() => expectDifferenceClose(0.005 + 5e-5, 0.005, 8e8, 8e8 + 0.005)).not.toThrow();
    expect(() => expectDifferenceClose(0.005 + 2e-4, 0.005, 8e8, 8e8 + 0.005)).toThrow();
    expect(() => expectDifferenceClose(-3, -3, 10, 7)).not.toThrow();
  });

  it('expectDifferenceClose demands exact equality when Baseline and simulated are equal', () => {
    expect(() => expectDifferenceClose(0, 0, 138.6, 138.6)).not.toThrow();
    expect(() => expectDifferenceClose(1e-14, 0, 138.6, 138.6)).toThrow();
  });

  it('expectPercentClose uses 1e-11 × (|S| + |B|) / |B| percentage points', () => {
    // B = 1e-6, S = 8.784e9: tolerance is about 8.784e4 points, relative to |S|/|B|.
    const baseline = 1e-6;
    const simulated = 8.784e9;
    const expected = ((simulated - baseline) / baseline) * 100;
    const tolerance = percentTolerance(baseline, simulated);
    expect(() =>
      expectPercentClose(expected + tolerance / 2, expected, baseline, simulated)
    ).not.toThrow();
    expect(() =>
      expectPercentClose(expected + tolerance * 2, expected, baseline, simulated)
    ).toThrow();
  });

  it('expectPercentClose requires null for a zero Baseline and a number otherwise', () => {
    expect(() => expectPercentClose(null, null, 0, 5)).not.toThrow();
    expect(() => expectPercentClose(0, null, 0, 5)).toThrow();
    expect(() => expectPercentClose(null, 12, 10, 5)).toThrow();
    expect(() => expectPercentClose(-50, null, 10, 5)).toThrow();
    expect(() => expectPercentClose(-50, -50, 10, 5)).not.toThrow();
  });

  it('expectReferenceClose uses 1e-9 kWh, 1e-6 Rp and 1e-6 percentage points', () => {
    expect(() => expectReferenceClose(138.6 + 5e-10, 138.6, 'kwh')).not.toThrow();
    expect(() => expectReferenceClose(138.6 + 5e-9, 138.6, 'kwh')).toThrow();
    expect(() => expectReferenceClose(207900 + 5e-7, 207900, 'rp')).not.toThrow();
    expect(() => expectReferenceClose(207900 + 5e-6, 207900, 'rp')).toThrow();
    expect(() => expectReferenceClose(-43.29 + 5e-7, -43.29, 'percent')).not.toThrow();
    expect(() => expectReferenceClose(-43.29 + 5e-6, -43.29, 'percent')).toThrow();
  });

  it('accepts half the tolerance and rejects twice the tolerance for any operands', () => {
    // Feature: support helpers, tolerance boundary
    const magnitude = fc.double({ min: 1e-6, max: 1e9, noNaN: true });
    fc.assert(
      fc.property(magnitude, magnitude, fc.boolean(), (baseline, simulated, isNegative) => {
        // Equal operands demand exact equality, which has its own test above.
        fc.pre(baseline !== simulated);
        const sign = isNegative ? -1 : 1;
        const valueTol = valueTolerance(baseline);
        expectValueClose(baseline + sign * valueTol * 0.5, baseline);
        expect(() => expectValueClose(baseline + sign * valueTol * 2, baseline)).toThrow();

        const diffTol = differenceTolerance(baseline, simulated);
        const expectedDifference = simulated - baseline;
        expectDifferenceClose(
          expectedDifference + sign * diffTol * 0.5,
          expectedDifference,
          baseline,
          simulated
        );
        expect(() =>
          expectDifferenceClose(
            expectedDifference + sign * diffTol * 2,
            expectedDifference,
            baseline,
            simulated
          )
        ).toThrow();
      }),
      { numRuns: 100 }
    );
  });
});

describe('arbitraries: numeric fields within D-15', () => {
  it('generate values inside their bounds with at most 2 decimal places', () => {
    fc.assert(
      fc.property(
        arbBillingPeriodDays,
        arbPowerWatts,
        arbHoursPerDay,
        arbQuantity,
        arbTariff,
        (billingPeriodDays, powerWatts, hoursPerDay, quantity, tariff) => {
          expect(Number.isInteger(billingPeriodDays)).toBe(true);
          expect(billingPeriodDays).toBeGreaterThanOrEqual(1);
          expect(billingPeriodDays).toBeLessThanOrEqual(MAX_BILLING_PERIOD_DAYS);
          expect(powerWatts).toBeGreaterThanOrEqual(MIN_POWER_WATTS);
          expect(powerWatts).toBeLessThanOrEqual(MAX_POWER_WATTS);
          expect(decimalPlaces(powerWatts)).toBeLessThanOrEqual(2);
          expect(hoursPerDay).toBeGreaterThanOrEqual(MIN_HOURS_PER_DAY);
          expect(hoursPerDay).toBeLessThanOrEqual(MAX_HOURS_PER_DAY);
          expect(decimalPlaces(hoursPerDay)).toBeLessThanOrEqual(2);
          expect(Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_QUANTITY).toBe(
            true
          );
          expect(tariff).toBeGreaterThanOrEqual(0);
          expect(tariff).toBeLessThanOrEqual(MAX_TARIFF_PER_KWH);
          expect(decimalPlaces(tariff)).toBeLessThanOrEqual(2);
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });

  it('arbDaysPerPeriod stays within 1..billingPeriodDays', () => {
    fc.assert(
      fc.property(
        arbBillingPeriodDays.chain((bpd) => fc.tuple(fc.constant(bpd), arbDaysPerPeriod(bpd))),
        ([bpd, days]) => {
          expect(Number.isInteger(days) && days >= 1 && days <= bpd).toBe(true);
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });

  it('are biased to the documented boundary values', () => {
    expect(new Set(sample(arbBillingPeriodDays, 500))).toEqual(
      expect.objectContaining(new Set([1, 28, 30, 31, 365, 366]))
    );
    const powers = sample(arbPowerWatts, 500);
    expect(powers).toContain(0.1);
    expect(powers).toContain(50_000);
    const hours = sample(arbHoursPerDay, 500);
    expect(hours).toContain(0.01);
    expect(hours).toContain(24);
    const tariffs = sample(arbTariff, 500);
    expect(tariffs).toContain(0);
    expect(tariffs).toContain(100_000);
  });
});

describe('arbitraries: text', () => {
  it('arbText generates 0..max code points, astral code points included', () => {
    const texts = sample(arbText(20), 400);
    expect(texts.every((text) => Array.from(text).length <= 20)).toBe(true);
    expect(texts.some((text) => Array.from(text).length === 20)).toBe(true);
    expect(texts.some((text) => text === '')).toBe(true);
    const codePoints = texts.flatMap((text) => Array.from(text, (c) => c.codePointAt(0) ?? 0));
    expect(codePoints.some((c) => c > 0xffff)).toBe(true);
    expect(codePoints.some((c) => c > 0x7f && c <= 0xffff)).toBe(true);
    // No lone surrogate: every generated text survives a JSON round trip.
    expect(texts.every((text) => JSON.parse(JSON.stringify(text)) === text)).toBe(true);
  });

  it('arbText(max, 1) never generates the empty text', () => {
    expect(sample(arbText(5, 1), 300).every((text) => text.length >= 1)).toBe(true);
  });

  it('arbName is 1..100 code points and never whitespace-only', () => {
    fc.assert(
      fc.property(arbName, (name) => {
        const length = Array.from(name).length;
        expect(length).toBeGreaterThanOrEqual(1);
        expect(length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
        expect(name.trim().length).toBeGreaterThan(0);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });
});

describe('arbitraries: appliances, overrides and persisted data', () => {
  it('arbAppliance builds valid Appliances with optional description', () => {
    const appliances = sample(
      fc.integer({ min: 1, max: 31 }).chain((bpd) => arbAppliance(bpd).map((a) => ({ a, bpd }))),
      300
    );
    for (const { a, bpd } of appliances) {
      expect(ID_PATTERN.test(a.id) && isValidId(a.id)).toBe(true);
      expect(APPLIANCE_CATEGORIES).toContain(a.category);
      expect(a.daysPerPeriod).toBeLessThanOrEqual(bpd);
      expect(a.powerWatts).toBeGreaterThanOrEqual(MIN_POWER_WATTS);
      expect(Array.from(a.description ?? '').length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    }
    expect(appliances.some(({ a }) => a.description === undefined)).toBe(true);
    expect(appliances.some(({ a }) => a.description !== undefined)).toBe(true);
  });

  it('arbApplianceList has unique ids and respects its length bounds', () => {
    fc.assert(
      fc.property(arbApplianceList(30, 0, 12), (list) => {
        expect(list.length).toBeLessThanOrEqual(12);
        expect(new Set(list.map((a) => a.id)).size).toBe(list.length);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    const lengths = sample(arbApplianceList(30, 2, 6), 300).map((list) => list.length);
    expect(Math.min(...lengths)).toBe(2);
    expect(Math.max(...lengths)).toBe(6);
  });

  it('arbApplianceList reaches the 200-Appliance limit with unique ids', () => {
    const lists = sample(arbApplianceList(30), 60);
    expect(Math.max(...lists.map((list) => list.length))).toBe(MAX_APPLIANCES);
    for (const list of lists) {
      expect(list.length).toBeLessThanOrEqual(MAX_APPLIANCES);
      expect(new Set(list.map((a) => a.id)).size).toBe(list.length);
    }
  });

  it('arbOverride has only the four Overridable_Field keys and never powerWatts', () => {
    const overrides = sample(arbOverride(30), 3000);
    const keys = new Set(overrides.flatMap((override) => Object.keys(override)));
    expect([...keys].sort()).toEqual([...OVERRIDABLE_FIELDS].sort());
    expect(keys.has('powerWatts')).toBe(false);
    expect(overrides.some((override) => Object.keys(override).length === 0)).toBe(true);
    for (const override of overrides) {
      if (override.daysPerPeriod !== undefined)
        expect(override.daysPerPeriod).toBeLessThanOrEqual(30);
      if (override.quantity !== undefined)
        expect(override.quantity).toBeLessThanOrEqual(MAX_QUANTITY);
    }
  });

  it('arbOverrideMap keys come from the Appliances and withOrphans adds unknown ids', () => {
    fc.assert(
      fc.property(
        arbApplianceList(30, 0, 8).chain((appliances) =>
          fc.tuple(
            fc.constant(appliances),
            arbOverrideMap(appliances, 30),
            arbOverrideMapWithOrphans(appliances, 30)
          )
        ),
        ([appliances, map, withOrphans]) => {
          const ids = new Set(appliances.map((a) => a.id));
          expect(Object.keys(map).every((key) => ids.has(key))).toBe(true);
          expect(Object.values(map).every((override) => Object.keys(override).length > 0)).toBe(
            true
          );
          expect(Object.keys(withOrphans).some((key) => !ids.has(key))).toBe(true);
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });

  it('arbPersistedData conforms to the persisted model shape and 25.4 conditions', () => {
    fc.assert(
      fc.property(arbPersistedData, (data) => {
        const { appliances, settings, scenarios } = data;
        expect(appliances.length).toBeLessThanOrEqual(MAX_APPLIANCES);
        expect(scenarios.length).toBeLessThanOrEqual(MAX_SCENARIOS);
        expect(settings.currency).toBe('IDR');
        expect(settings.billingPeriodDays).toBeGreaterThanOrEqual(1);
        expect(settings.billingPeriodDays).toBeLessThanOrEqual(MAX_BILLING_PERIOD_DAYS);
        expect(settings.tariffPerKwh).toBeGreaterThanOrEqual(0);
        expect(settings.tariffPerKwh).toBeLessThanOrEqual(MAX_TARIFF_PER_KWH);
        expect(typeof settings.isExampleTariff).toBe('boolean');
        expect(typeof data.isDemoData).toBe('boolean');
        const ids = new Set(appliances.map((a) => a.id));
        expect(ids.size).toBe(appliances.length);
        expect(appliances.every((a) => a.daysPerPeriod <= settings.billingPeriodDays)).toBe(true);
        expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
        for (const scenario of scenarios) {
          expect(Array.from(scenario.name).length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
          expect(scenario.name.trim().length).toBeGreaterThan(0);
          expect(scenario.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
          expect(Object.keys(scenario.applianceOverrides).every((key) => ids.has(key))).toBe(true);
        }
        // Data is JSON-representable and survives a round trip unchanged (25.1).
        expect(JSON.parse(JSON.stringify(data))).toEqual(data);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });

  it('arbPersistedData covers the 25.4 boundary cases', () => {
    const datasets = sample(arbPersistedData, 150);
    expect(datasets.some((d) => d.appliances.length === 0)).toBe(true);
    expect(datasets.some((d) => d.scenarios.length === 0)).toBe(true);
    expect(datasets.some((d) => d.settings.tariffPerKwh === 0)).toBe(true);
    const scenarios = datasets.flatMap((d) => d.scenarios);
    expect(scenarios.some((s) => Object.keys(s.applianceOverrides).length === 0)).toBe(true);
    expect(
      scenarios.some((s) => Object.values(s.applianceOverrides).some((o) => o.isExcluded === true))
    ).toBe(true);
    const appliances = datasets.flatMap((d) => d.appliances);
    expect(appliances.some((a) => !Number.isInteger(a.hoursPerDay))).toBe(true);
    expect(appliances.some((a) => Array.from(a.name).length === MAX_NAME_LENGTH)).toBe(true);
    expect(
      appliances.some((a) => Array.from(a.description ?? '').length === MAX_DESCRIPTION_LENGTH)
    ).toBe(true);
  });
});

/** Independent validity predicate for the invalid-value checks (D-15 and 6.x). */
function isValidValue(
  field: InvalidValueField,
  value: unknown,
  billingPeriodDays: number
): boolean {
  const range = (min: number, max: number, maxDecimals: number | null): boolean =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (maxDecimals === null ? Number.isInteger(value) : decimalPlaces(value) <= maxDecimals);
  switch (field) {
    case 'powerWatts':
      return range(MIN_POWER_WATTS, MAX_POWER_WATTS, 2);
    case 'hoursPerDay':
      return range(MIN_HOURS_PER_DAY, MAX_HOURS_PER_DAY, 2);
    case 'tariffPerKwh':
      return range(0, MAX_TARIFF_PER_KWH, 2);
    case 'daysPerPeriod':
      return range(1, billingPeriodDays, null);
    case 'quantity':
      return range(1, MAX_QUANTITY, null);
    case 'billingPeriodDays':
      return range(1, MAX_BILLING_PERIOD_DAYS, null);
    case 'name':
      return (
        typeof value === 'string' &&
        value.trim() !== '' &&
        Array.from(value).length <= MAX_NAME_LENGTH
      );
    case 'category':
      return (
        typeof value === 'string' && (APPLIANCE_CATEGORIES as readonly string[]).includes(value)
      );
    case 'description':
      return typeof value === 'string' && Array.from(value).length <= MAX_DESCRIPTION_LENGTH;
    case 'currency':
      return value === 'IDR';
    case 'isExampleTariff':
      return typeof value === 'boolean';
  }
}

const NUMERIC_COMMON = [
  'notANumber',
  'positiveInfinity',
  'negativeInfinity',
  'minusOne',
  'aboveMaximum',
  'numericString',
  'null',
  'object',
  'whitespaceString',
];

const EXPECTED_CATEGORIES: Readonly<Record<InvalidValueField, readonly string[]>> = {
  powerWatts: [...NUMERIC_COMMON, 'zero', 'belowMinimum', 'tooManyDecimals'],
  hoursPerDay: [...NUMERIC_COMMON, 'zero', 'belowMinimum', 'tooManyDecimals'],
  tariffPerKwh: [...NUMERIC_COMMON, 'belowMinimum', 'tooManyDecimals'],
  daysPerPeriod: [...NUMERIC_COMMON, 'zero', 'nonInteger'],
  quantity: [...NUMERIC_COMMON, 'zero', 'nonInteger'],
  billingPeriodDays: [...NUMERIC_COMMON, 'zero', 'nonInteger'],
  name: ['null', 'object', 'number', 'emptyString', 'whitespaceString', 'tooLong'],
  category: ['null', 'object', 'number', 'emptyString', 'notACategory'],
  description: ['null', 'object', 'number', 'tooLong'],
  currency: ['null', 'object', 'number', 'wrongCurrency'],
  isExampleTariff: ['notBoolean'],
};

describe('arbitraries: invalid values (§13.3 arbInvalidValue)', () => {
  const fields = Object.keys(EXPECTED_CATEGORIES) as InvalidValueField[];

  it.each(fields)('%s: every required invalid category is defined and producible', (field) => {
    const categories = invalidValueCategories(field, { billingPeriodDays: 31 });
    expect(Object.keys(categories).sort()).toEqual([...EXPECTED_CATEGORIES[field]].sort());
    for (const arbitrary of Object.values(categories)) {
      expect(sample(arbitrary, 20)).toHaveLength(20);
    }
  });

  it.each(fields)('%s: arbInvalidValue only produces invalid values', (field) => {
    fc.assert(
      fc.property(arbInvalidValue(field, { billingPeriodDays: 31 }), (value) => {
        expect(isValidValue(field, value, 31)).toBe(false);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
  });

  it('numeric categories have the documented shapes', () => {
    const power = invalidValueCategories('powerWatts');
    expect(sample(power.belowMinimum ?? fc.constant(null), 3)).toEqual([0.09, 0.09, 0.09]);
    expect(sample(power.aboveMaximum ?? fc.constant(null), 1)).toEqual([50_000.01]);
    const decimals = sample(power.tooManyDecimals ?? fc.constant(0), 300) as number[];
    expect(decimals).toContain(12.345);
    expect(
      decimals.every((v) => decimalPlaces(v) === 3 && v >= MIN_POWER_WATTS && v <= MAX_POWER_WATTS)
    ).toBe(true);
    expect(
      sample(invalidValueCategories('hoursPerDay').belowMinimum ?? fc.constant(null), 1)
    ).toEqual([0.009]);
    expect(
      sample(invalidValueCategories('hoursPerDay').aboveMaximum ?? fc.constant(null), 1)
    ).toEqual([24.01]);
    const days = invalidValueCategories('daysPerPeriod', { billingPeriodDays: 28 });
    expect(sample(days.aboveMaximum ?? fc.constant(null), 1)).toEqual([29]);
    const nonIntegers = sample(days.nonInteger ?? fc.constant(0), 100) as number[];
    expect(nonIntegers.every((v) => !Number.isInteger(v))).toBe(true);
    const tariff = invalidValueCategories('tariffPerKwh');
    expect(sample(tariff.minusOne ?? fc.constant(null), 1)).toEqual([-1]);
    expect(tariff.zero).toBeUndefined();
    const objects = sample(power.object ?? fc.constant(null), 100);
    expect(objects.every((v) => typeof v === 'object' && v !== null)).toBe(true);
    const numericStrings = sample(power.numericString ?? fc.constant(null), 100);
    expect(
      numericStrings.every(
        (v) => typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))
      )
    ).toBe(true);
    const whitespace = sample(power.whitespaceString ?? fc.constant(''), 300) as string[];
    expect(whitespace.every((v) => v.length > 0 && v.trim() === '')).toBe(true);
    expect(whitespace.some((v) => v.includes('\u00a0'))).toBe(true);
    expect(whitespace.some((v) => v.includes('\t'))).toBe(true);
    expect(whitespace.some((v) => /[\n\r]/.test(v))).toBe(true);
    expect(Number.isNaN(sample(power.notANumber ?? fc.constant(0), 1)[0])).toBe(true);
    expect(sample(power.positiveInfinity ?? fc.constant(0), 1)).toEqual([Infinity]);
    expect(sample(power.negativeInfinity ?? fc.constant(0), 1)).toEqual([-Infinity]);
  });

  it('text categories cover over-long and whitespace-only names and non-category strings', () => {
    const name = invalidValueCategories('name');
    const tooLong = sample(name.tooLong ?? fc.constant(''), 50) as string[];
    expect(tooLong.every((v) => Array.from(v).length > MAX_NAME_LENGTH)).toBe(true);
    const category = sample(
      invalidValueCategories('category').notACategory ?? fc.constant(0),
      100
    ) as string[];
    expect(category.every((v) => !(APPLIANCE_CATEGORIES as readonly string[]).includes(v))).toBe(
      true
    );
    const description = invalidValueCategories('description').tooLong ?? fc.constant('');
    expect(
      (sample(description, 20) as string[]).every(
        (v) => Array.from(v).length > MAX_DESCRIPTION_LENGTH
      )
    ).toBe(true);
  });
});

describe('arbitraries: decimal text (6.11)', () => {
  const GROUPED = /^[1-9][0-9]{0,2}[.,][0-9]{3}$/;
  const VALID = /^\d+(?:[.,]\d{1,2})?$/;

  it('arbValidDecimalText is valid after trimming, never grouped-ambiguous, with both separators', () => {
    const texts = sample(arbValidDecimalText, 400);
    for (const text of texts) {
      const trimmed = text.trim();
      expect(trimmed).toMatch(VALID);
      expect(trimmed).not.toMatch(GROUPED);
    }
    expect(texts.some((t) => t.includes('.'))).toBe(true);
    expect(texts.some((t) => t.includes(','))).toBe(true);
    expect(texts.some((t) => /^\s*0\d/.test(t))).toBe(true);
    expect(texts.some((t) => t !== t.trim())).toBe(true);
  });

  it.each([
    ['empty', (t: string) => t.trim() === ''],
    ['sign', (t: string) => /^[+-]\d+[.,]5$/.test(t)],
    ['exponent', (t: string) => /^\d+[eE]-?\d$/.test(t)],
    ['internalSpace', (t: string) => /^\d+[ \u00a0\t]\d+$/.test(t)],
    ['extraSeparator', (t: string) => /^\d+[.,][.,]\d+$/.test(t)],
    ['leadingSeparator', (t: string) => /^[.,]\d+$/.test(t)],
    ['trailingSeparator', (t: string) => /^\d+[.,]$/.test(t)],
    ['letters', (t: string) => /[A-Za-z]/.test(t)],
    ['grouped', (t: string) => GROUPED.test(t)],
    ['manyFractionDigits', (t: string) => /^\d+[.,]\d{4,}$/.test(t)],
  ] as const)('mutation %s is producible and has its shape', (kind, matches) => {
    const texts = sample(decimalTextMutations[kind], 100);
    expect(texts.every(matches)).toBe(true);
  });

  it('arbDecimalText mixes valid texts and mutations', () => {
    const texts = sample(arbDecimalText, 400);
    expect(texts.some((t) => VALID.test(t.trim()) && !GROUPED.test(t.trim()))).toBe(true);
    expect(texts.some((t) => !VALID.test(t.trim()))).toBe(true);
    expect(texts.some((t) => GROUPED.test(t))).toBe(true);
  });
});

describe('arbitraries: simulator commands', () => {
  const appliances = sample(arbApplianceList(30, 3, 5), 1)[0] ?? [];
  const ids = new Set(appliances.map((a) => a.id));

  it('arbSimulatorCommandSpec covers every command kind with valid references', () => {
    const specs = sample(arbSimulatorCommandSpec(appliances, 30), 500);
    const kinds = new Set(specs.map((s) => s.kind));
    expect([...kinds].sort()).toEqual(
      [
        'leave',
        'openScenario',
        'reset',
        'saveAsNew',
        'setInvalidValue',
        'setValue',
        'toggleInclude',
        'update',
      ].sort()
    );
    for (const spec of specs) {
      if ('applianceId' in spec) expect(ids.has(spec.applianceId)).toBe(true);
      if (spec.kind === 'setValue') {
        expect(Number.isFinite(spec.value) && spec.value > 0).toBe(true);
        if (spec.field === 'daysPerPeriod') expect(spec.value).toBeLessThanOrEqual(30);
        if (spec.field === 'quantity') expect(spec.value).toBeLessThanOrEqual(MAX_QUANTITY);
        if (spec.field === 'hoursPerDay') expect(spec.value).toBeLessThanOrEqual(MAX_HOURS_PER_DAY);
      }
      if (spec.kind === 'openScenario') expect(spec.scenarioIndex).toBeLessThan(MAX_SCENARIOS);
    }
  });

  it('never names an Appliance when there are none', () => {
    const specs = sample(arbSimulatorCommandSpec([], 30), 200);
    expect(specs.every((spec) => !('applianceId' in spec))).toBe(true);
  });

  it('arbSimulatorCommand yields runnable fc.commands sequences', () => {
    interface Model {
      executed: SimulatorCommandSpec[];
    }
    fc.assert(
      fc.property(
        arbSimulatorCommand<Model, { executed: number }>(appliances, {
          run: (spec, model, real) => {
            model.executed.push(spec);
            real.executed += 1;
          },
        }),
        (commands) => {
          const model: Model = { executed: [] };
          const real = { executed: 0 };
          fc.modelRun(() => ({ model, real }), commands);
          expect(real.executed).toBe(model.executed.length);
          expect(String(commands)).toBeTypeOf('string');
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('exact decimal oracle (design §4.8, Property 43)', () => {
  const ac = { powerWatts: 500, hoursPerDay: 8, daysPerPeriod: 30, quantity: 1 };
  const laptop = { powerWatts: 65, hoursPerDay: 8, daysPerPeriod: 30, quantity: 1 };
  const lamp = { powerWatts: 10, hoursPerDay: 10, daysPerPeriod: 30, quantity: 1 };

  it('parses decimal texts and numbers exactly', () => {
    expect(exactFromString('12.34')).toEqual({ units: 1234n, scale: 2 });
    expect(exactFromString('-0.5')).toEqual({ units: -5n, scale: 1 });
    expect(exactFromString('1e-7')).toEqual({ units: 1n, scale: 7 });
    expect(exactFromString('1.5e3')).toEqual({ units: 1500n, scale: 0 });
    expect(exactFromNumber(0.1)).toEqual({ units: 1n, scale: 1 });
    expect(() => exactFromString('abc')).toThrow(RangeError);
    expect(() => exactFromNumber(Number.NaN)).toThrow(RangeError);
    expect(() => exactFromNumber(Infinity)).toThrow(RangeError);
  });

  it('supports exact arithmetic and comparison', () => {
    const a = exactFromString('0.1');
    const b = exactFromString('0.2');
    expect(exactCompare(exactAdd(a, b), exactFromString('0.3'))).toBe(0);
    expect(exactCompare(exactSubtract(a, b), exactFromString('-0.1'))).toBe(0);
    expect(exactCompare(exactMultiply(a, b), exactFromString('0.02'))).toBe(0);
    expect(exactCompare(exactAbs(exactSubtract(a, b)), a)).toBe(0);
    expect(exactCompare(a, b)).toBeLessThan(0);
    expect(exactCompare(b, a)).toBeGreaterThan(0);
    expect(exactCompare(exactSum([a, b, a]), exactFromString('0.4'))).toBe(0);
    expect(exactCompare(exactSum([]), exactFromString('0'))).toBe(0);
  });

  it('computes 500 W × 8 h × 30 d × 1 / 1000 = 120 kWh exactly', () => {
    const energy = exactApplianceEnergyKwh(ac);
    expect(exactCompare(energy, exactFromString('120'))).toBe(0);
    expect(formatExactEnergy(energy)).toBe('120,00 kWh');
  });

  it('reproduces the Demo_Data reference total 138.6 kWh and Rp207.900', () => {
    const energies = DEMO_DATA.appliances.map(exactApplianceEnergyKwh);
    expect(energies.map(formatExactEnergy)).toEqual(['120,00 kWh', '15,60 kWh', '3,00 kWh']);
    const total = exactSum(energies);
    expect(exactCompare(total, exactFromString('138.6'))).toBe(0);
    expect(formatExactEnergy(total)).toBe('138,60 kWh');
    expect(formatExactCost(exactCost(total, DEMO_DATA.settings.tariffPerKwh))).toBe('Rp207.900');
    expect(exactSum([ac, laptop, lamp].map(exactApplianceEnergyKwh))).toEqual(total);
  });

  it('formats differences and saved values with a sign only when they do not round to zero', () => {
    expect(formatExactEnergy(exactFromString('-60'))).toBe('-60,00 kWh');
    expect(formatExactCost(exactFromString('-90000'))).toBe('-Rp90.000');
    expect(formatExactEnergy(exactFromString('-0.004'))).toBe('0,00 kWh');
    expect(formatExactCost(exactFromString('-0.4'))).toBe('Rp0');
    expect(formatExactCost(exactFromString('0'))).toBe('Rp0');
  });

  it('rounds half away from zero (halfExpand)', () => {
    expect(formatExactEnergy(exactFromString('0.125'))).toBe('0,13 kWh');
    expect(formatExactEnergy(exactFromString('1.005'))).toBe('1,01 kWh');
    expect(formatExactEnergy(exactFromString('-0.005'))).toBe('-0,01 kWh');
    expect(formatExactEnergy(exactFromString('0.0049999999'))).toBe('0,00 kWh');
    expect(formatExactCost(exactFromString('2.5'))).toBe('Rp3');
    expect(formatExactCost(exactFromString('-2.5'))).toBe('-Rp3');
    expect(formatExactCost(exactFromString('0.5'))).toBe('Rp1');
    expect(roundHalfExpand(exactFromString('-1.005'), 2)).toBe(-101n);
    expect(roundHalfExpand(exactFromString('7'), 2)).toBe(700n);
  });

  it('handles the largest and the smallest magnitudes without loss', () => {
    const largest = exactApplianceEnergyKwh({
      powerWatts: MAX_POWER_WATTS,
      hoursPerDay: MAX_HOURS_PER_DAY,
      daysPerPeriod: MAX_BILLING_PERIOD_DAYS,
      quantity: MAX_QUANTITY,
    });
    expect(formatExactEnergy(largest)).toBe('43.920.000,00 kWh');
    expect(formatExactCost(exactCost(largest, MAX_TARIFF_PER_KWH))).toBe('Rp4.392.000.000.000');
    expect(formatExactCost(exactFromString('65880000000'))).toBe('Rp65.880.000.000');
    const smallest = exactApplianceEnergyKwh({
      powerWatts: MIN_POWER_WATTS,
      hoursPerDay: MIN_HOURS_PER_DAY,
      daysPerPeriod: 1,
      quantity: 1,
    });
    expect(exactCompare(smallest, exactFromString('0.000001'))).toBe(0);
    expect(formatExactEnergy(smallest)).toBe('0,00 kWh');
  });

  it('agrees with double arithmetic within the value tolerance for generated Appliances', () => {
    fc.assert(
      fc.property(arbAppliance(366), arbTariff, (appliance, tariff) => {
        const energy = exactApplianceEnergyKwh(appliance);
        const doubleEnergy =
          (appliance.powerWatts *
            appliance.hoursPerDay *
            appliance.daysPerPeriod *
            appliance.quantity) /
          1000;
        expectValueClose(doubleEnergy, toNumber(energy));
        expectValueClose(doubleEnergy * tariff, toNumber(exactCost(energy, tariff)));
      }),
      { numRuns: 100 }
    );
  });

  it('measures the distance to the nearest display rounding boundary', () => {
    const energyDigits = 2;
    expect(
      exactCompare(
        distanceToRoundingBoundary(exactFromString('0.125'), energyDigits),
        exactFromString('0')
      )
    ).toBe(0);
    expect(
      exactCompare(
        distanceToRoundingBoundary(exactFromString('1'), energyDigits),
        exactFromString('0.005')
      )
    ).toBe(0);
    expect(
      exactCompare(
        distanceToRoundingBoundary(exactFromString('-1'), energyDigits),
        exactFromString('0.005')
      )
    ).toBe(0);
    expect(
      exactCompare(distanceToRoundingBoundary(exactFromString('2.4'), 0), exactFromString('0.1'))
    ).toBe(0);
    expect(
      exactCompare(
        distanceToRoundingBoundary(exactFromString('0.12'), 3),
        exactFromString('0.0005')
      )
    ).toBe(0);
  });

  it('skips only values within 1e-13 × S of a rounding boundary (D-21)', () => {
    const magnitude = exactFromString('1');
    // 1e-14 below the boundary 1.005: inside the 1e-13 window. 1e-12 below: outside.
    expect(isWithinRoundingWindow(exactFromString('1.00499999999999'), 2, magnitude)).toBe(true);
    expect(isWithinRoundingWindow(exactFromString('1.004999999999'), 2, magnitude)).toBe(false);
    expect(isWithinRoundingWindow(exactFromString('-1.00500000000001'), 2, magnitude)).toBe(true);
    // Exact ties are always inside the window, even for a zero magnitude.
    expect(isWithinRoundingWindow(exactFromString('0.125'), 2, exactFromString('0'))).toBe(true);
    // The window scales with S: 1e-13 × 1e9 = 1e-4.
    expect(
      isWithinRoundingWindow(exactFromString('1.00499'), 2, exactFromString('1000000000'))
    ).toBe(true);
    expect(isWithinRoundingWindow(exactFromString('1.00499'), 2, magnitude)).toBe(false);
  });
});

describe('storage doubles (design §7.1)', () => {
  const KEY = 'plugwise:test';

  it('MemoryStorage reads, writes, overwrites and removes', () => {
    const storage = new MemoryStorage({ seeded: '1' });
    expect(storage.getItem('seeded')).toBe('1');
    expect(storage.getItem(KEY)).toBeNull();
    storage.setItem(KEY, 'a');
    storage.setItem(KEY, 'b');
    expect(storage.getItem(KEY)).toBe('b');
    expect(storage.keys().sort()).toEqual([KEY, 'seeded']);
    storage.removeItem(KEY);
    expect(storage.getItem(KEY)).toBeNull();
    expect(storage.has(KEY)).toBe(false);
    expect(storage.size).toBe(1);
    expect(() => storage.removeItem('missing')).not.toThrow();
  });

  it('the spy double records every call with its key, including reads that return null', () => {
    const storage = createSpyStorage({ present: 'x' });
    const asStorageLike: StorageLike = storage;
    expect(asStorageLike.getItem('missing')).toBeNull();
    expect(asStorageLike.getItem('present')).toBe('x');
    asStorageLike.setItem(KEY, 'value');
    asStorageLike.removeItem(KEY);
    asStorageLike.removeItem('never-stored');
    expect(storage.calls).toEqual([
      { method: 'getItem', key: 'missing', result: null, threw: false },
      { method: 'getItem', key: 'present', result: 'x', threw: false },
      { method: 'setItem', key: KEY, value: 'value', threw: false },
      { method: 'removeItem', key: KEY, threw: false },
      { method: 'removeItem', key: 'never-stored', threw: false },
    ]);
    expect(storage.callsOf('removeItem').map((call) => call.key)).toEqual([KEY, 'never-stored']);
    expect(storage.callsForKey(KEY).map((call) => call.method)).toEqual(['setItem', 'removeItem']);
    expect(storage.peek('present')).toBe('x');
    // `peek` and the wrapped storage are not calls.
    expect(storage.calls).toHaveLength(5);
    storage.clearCalls();
    expect(storage.calls).toHaveLength(0);
  });

  it('the throwing double throws on every method by default and still records the calls', () => {
    const storage = createThrowingStorage();
    expect(() => storage.getItem(KEY)).toThrow();
    expect(() => storage.setItem(KEY, 'v')).toThrow();
    expect(() => storage.removeItem(KEY)).toThrow();
    expect(storage.calls.map((call) => [call.method, call.key, call.threw])).toEqual([
      ['getItem', KEY, true],
      ['setItem', KEY, true],
      ['removeItem', KEY, true],
    ]);
    expect(storage.inner.size).toBe(0);
  });

  it('the throwing double can fail one method on one key and pass the rest through', () => {
    const custom = new Error('quota');
    const storage = createThrowingStorage(
      { methods: ['setItem'], keys: ['backup'], error: () => custom },
      { snapshot: 'old' }
    );
    expect(() => storage.setItem('backup', 'raw')).toThrow(custom);
    expect(storage.inner.has('backup')).toBe(false);
    storage.setItem('snapshot', 'new');
    expect(storage.getItem('snapshot')).toBe('new');
    expect(storage.getItem('backup')).toBeNull();
    storage.removeItem('snapshot');
    expect(storage.callsOf('setItem').map((call) => call.threw)).toEqual([true, false]);
    storage.failOn = null;
    expect(() => storage.setItem('backup', 'raw')).not.toThrow();
    expect(storage.peek('backup')).toBe('raw');
    storage.failOn = { methods: ['getItem'] };
    expect(() => storage.getItem('snapshot')).toThrow();
  });
});
