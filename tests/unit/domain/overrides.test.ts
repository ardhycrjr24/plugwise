/**
 * Tests of the override application (Task 13.2; design §5.1, §5.2; requirements 15.10, 15.14,
 * 19.1–19.3, D-2, A-5). Properties 24, 25 and 26 plus the examples around them.
 *
 * Property 25 is checked through `compareScenario` against an exact decimal reference computed in
 * this file (it does not use the production energy helpers), because the property is about the
 * simulated and Baseline totals.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyOverride, applyOverrides, compareScenario } from '@/domain/calculations';
import type { Appliance } from '@/domain/models/appliance';
import type { ApplianceOverride, OverrideMap } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import {
  PROPERTY_NUM_RUNS,
  arbApplianceList,
  arbOverrideMap,
  arbOverrideMapWithOrphans,
  arbSettings,
} from '../../support/arbitraries';
import {
  exactApplianceEnergyKwh,
  exactCost,
  exactSum,
  type ExactDecimal,
} from '../../support/exact-decimal';
import { expectValueClose } from '../../support/tolerance';

/** Most Appliances in a generated list: keeps the totals below the 1e9 kWh limit (39.2). */
const MAX_LIST_LENGTH = 5;

interface Case {
  readonly settings: ElectricitySettings;
  readonly appliances: Appliance[];
  readonly overrides: OverrideMap;
}

function arbCase(maxLength: number): fc.Arbitrary<Case> {
  return arbSettings.chain((settings) =>
    arbApplianceList(settings.billingPeriodDays, 0, maxLength).chain((appliances) =>
      arbOverrideMap(appliances, settings.billingPeriodDays).map((overrides) => ({
        settings,
        appliances,
        overrides,
      }))
    )
  );
}

function toNumber(value: ExactDecimal): number {
  return Number(value.units) / 10 ** value.scale;
}

function numberOrFail(value: unknown, what: string): number {
  return typeof value === 'number' ? value : expect.fail(`${what} is not a number`);
}

function appliance(id: string, overrides: Partial<Appliance> = {}): Appliance {
  return {
    id,
    name: `Name of ${id}`,
    category: 'Other',
    powerWatts: 100,
    hoursPerDay: 5,
    daysPerPeriod: 20,
    quantity: 2,
    ...overrides,
  };
}

/** A map with an own data property `key`, which an object literal cannot do for `__proto__`. */
function mapWithOwnKey(key: string, override: ApplianceOverride): OverrideMap {
  const map: Record<string, ApplianceOverride> = {};
  Object.defineProperty(map, key, {
    value: override,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return map;
}

function withoutKeys(map: OverrideMap, keep: ReadonlySet<string>): OverrideMap {
  return Object.fromEntries(Object.entries(map).filter(([key]) => keep.has(key)));
}

describe('Property 24: Overrides replace only overridable fields', () => {
  // Feature: plugwise, Property 24: Overrides replace only overridable fields
  // **Validates: Requirements 19.1, 19.2, 15.14**
  it('takes the three numeric fields from the override or the Baseline and the rest from the Baseline', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbCase(20), ({ appliances, overrides }) => {
        runs += 1;
        const context = JSON.stringify({ appliances, overrides });
        const appliancesBefore = structuredClone(appliances);
        const overridesBefore = structuredClone(overrides);

        const effective = applyOverrides(appliances, overrides);

        expect(effective.length, context).toBe(appliances.length);
        appliances.forEach((base, index) => {
          const result = effective[index];
          const override = Object.prototype.hasOwnProperty.call(overrides, base.id)
            ? overrides[base.id]
            : undefined;
          if (result === undefined) {
            return expect.fail(`no effective Appliance at ${index}: ${context}`);
          }
          expect(result.hoursPerDay, context).toBe(override?.hoursPerDay ?? base.hoursPerDay);
          expect(result.daysPerPeriod, context).toBe(override?.daysPerPeriod ?? base.daysPerPeriod);
          expect(result.quantity, context).toBe(override?.quantity ?? base.quantity);
          expect(result.isExcluded, context).toBe(override?.isExcluded ?? false);
          expect(result.id, context).toBe(base.id);
          expect(result.name, context).toBe(base.name);
          expect(result.category, context).toBe(base.category);
          expect(result.powerWatts, context).toBe(base.powerWatts);
          expect(result.description, context).toBe(base.description);
          expect('description' in result, context).toBe('description' in base);
          expect(result, context).not.toBe(base);
          expect(applyOverride(base, override), context).toEqual(result);
        });
        // The inputs are never mutated.
        expect(appliances, context).toEqual(appliancesBefore);
        expect(overrides, context).toEqual(overridesBefore);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
  });
});

describe('Property 25: Excluded Appliances count as zero only in the simulation', () => {
  // Feature: plugwise, Property 25: Excluded Appliances count as zero only in the simulation
  // **Validates: Requirements 15.10**
  it('sums only non-excluded effective energies for the simulation and leaves the Baseline alone', () => {
    let runs = 0;
    let runsWithExclusion = 0;
    fc.assert(
      fc.property(arbCase(MAX_LIST_LENGTH), ({ settings, appliances, overrides }) => {
        runs += 1;
        const context = JSON.stringify({ settings, appliances, overrides });
        const outcome = compareScenario(appliances, overrides, settings);
        if (!outcome.ok) {
          return expect.fail(`a valid input was rejected: ${context}`);
        }
        const result = outcome.value;

        const baselineEnergies: ExactDecimal[] = [];
        const simulatedEnergies: ExactDecimal[] = [];
        let hasExclusion = false;
        for (const base of appliances) {
          const override = new Map(Object.entries(overrides)).get(base.id);
          baselineEnergies.push(exactApplianceEnergyKwh(base));
          if (override?.isExcluded === true) {
            hasExclusion = true;
            continue;
          }
          simulatedEnergies.push(
            exactApplianceEnergyKwh({
              powerWatts: base.powerWatts,
              hoursPerDay: override?.hoursPerDay ?? base.hoursPerDay,
              daysPerPeriod: override?.daysPerPeriod ?? base.daysPerPeriod,
              quantity: override?.quantity ?? base.quantity,
            })
          );
        }
        if (hasExclusion) {
          runsWithExclusion += 1;
        }
        const expectedBaseline = exactSum(baselineEnergies);
        const expectedSimulated = exactSum(simulatedEnergies);

        expectValueClose(
          numberOrFail(result.simulatedEnergyKwh, `simulated energy ${context}`),
          toNumber(expectedSimulated)
        );
        expectValueClose(
          numberOrFail(result.baselineEnergyKwh, `baseline energy ${context}`),
          toNumber(expectedBaseline)
        );
        // The Baseline does not depend on any `isExcluded` flag: the same with no overrides at all.
        const withoutOverrides = compareScenario(appliances, {}, settings);
        expect(withoutOverrides.ok && withoutOverrides.value.baselineEnergyKwh, context).toBe(
          result.baselineEnergyKwh
        );
        expect(
          withoutOverrides.ok && withoutOverrides.value.baselineEstimatedCost,
          context
        ).toEqual(result.baselineEstimatedCost);
        // Costs follow the same rule when they are in range (an excluded Appliance costs 0).
        if (typeof result.simulatedEstimatedCost === 'number') {
          expectValueClose(
            result.simulatedEstimatedCost,
            toNumber(exactCost(expectedSimulated, settings.tariffPerKwh))
          );
        }
        if (typeof result.baselineEstimatedCost === 'number') {
          expectValueClose(
            result.baselineEstimatedCost,
            toNumber(exactCost(expectedBaseline, settings.tariffPerKwh))
          );
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(runsWithExclusion).toBeGreaterThan(0);
  });
});

describe('Property 26: Orphan overrides are ignored', () => {
  // Feature: plugwise, Property 26: Orphan overrides are ignored
  // **Validates: Requirements 19.3**
  it('leaves every field of the result unchanged and returns no error', () => {
    let runs = 0;
    fc.assert(
      fc.property(
        arbSettings.chain((settings) =>
          arbApplianceList(settings.billingPeriodDays, 0, 20).chain((appliances) =>
            arbOverrideMapWithOrphans(appliances, settings.billingPeriodDays).map((overrides) => ({
              settings,
              appliances,
              overrides,
            }))
          )
        ),
        ({ settings, appliances, overrides }) => {
          runs += 1;
          const context = JSON.stringify({ settings, appliances, overrides });
          const known = new Set(appliances.map((candidate) => candidate.id));
          const withoutOrphans = withoutKeys(overrides, known);
          expect(
            Object.keys(overrides).length,
            `the generator must add orphans: ${context}`
          ).toBeGreaterThan(Object.keys(withoutOrphans).length);

          expect(applyOverrides(appliances, overrides), context).toEqual(
            applyOverrides(appliances, withoutOrphans)
          );
          const withOrphans = compareScenario(appliances, overrides, settings);
          expect(withOrphans.ok, context).toBe(true);
          expect(withOrphans, context).toEqual(
            compareScenario(appliances, withoutOrphans, settings)
          );
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
  });
});

describe('applyOverride and applyOverrides examples', () => {
  it('returns the Baseline values and isExcluded false for no override and for {}', () => {
    const base = appliance('a', { description: 'Kept' });
    const expected = { ...base, isExcluded: false };
    expect(applyOverride(base, undefined)).toEqual(expected);
    expect(applyOverride(base, {})).toEqual(expected);
  });

  it('returns identical values for an empty override map and keeps the order of the list', () => {
    const list = [appliance('c'), appliance('a'), appliance('b', { powerWatts: 7 })];
    const effective = applyOverrides(list, {});
    expect(effective.map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
    expect(effective).toEqual(list.map((entry) => ({ ...entry, isExcluded: false })));
    expect(applyOverrides([], { a: { quantity: 3 } })).toEqual([]);
  });

  it('gives an Appliance without an override its Baseline values, also for a duplicate copy (19.2, 4.4)', () => {
    const original = appliance('original');
    const copy = appliance('copy');
    const effective = applyOverrides([original, copy], { original: { hoursPerDay: 1 } });
    expect(effective[0]?.hoursPerDay).toBe(1);
    expect(effective[1]).toEqual({ ...copy, isExcluded: false });
    expect(effective[1]?.hoursPerDay).toBe(copy.hoursPerDay);
  });

  it.each<{ readonly name: string; readonly override: ApplianceOverride }>([
    { name: 'hoursPerDay only', override: { hoursPerDay: 1.5 } },
    { name: 'daysPerPeriod only', override: { daysPerPeriod: 3 } },
    { name: 'quantity only', override: { quantity: 9 } },
    { name: 'isExcluded true only', override: { isExcluded: true } },
  ])('replaces only the keys present in a partial override: $name', ({ override }) => {
    const base = appliance('a');
    const effective = applyOverride(base, override);
    expect(effective).toEqual({ ...base, ...override, isExcluded: override.isExcluded ?? false });
  });

  it('treats an explicit isExcluded false like an absent flag and keeps the other overrides', () => {
    const base = appliance('a');
    expect(applyOverride(base, { isExcluded: false, quantity: 4 })).toEqual({
      ...base,
      quantity: 4,
      isExcluded: false,
    });
  });

  it('omits the description key when the Baseline has none and keeps an empty description', () => {
    expect('description' in applyOverride(appliance('a'), { quantity: 2 })).toBe(false);
    const empty = applyOverride(appliance('a', { description: '' }), undefined);
    expect(empty.description).toBe('');
  });

  it('returns new objects and does not mutate frozen inputs', () => {
    const base = Object.freeze(appliance('a', { description: 'x' }));
    const override = Object.freeze({ hoursPerDay: 2 });
    const list = Object.freeze([base]);
    const map = Object.freeze({ a: override });
    const effective = applyOverrides(list, map);
    expect(effective[0]).not.toBe(base);
    expect(effective[0]?.hoursPerDay).toBe(2);
    expect(base.hoursPerDay).toBe(5);
  });

  it('ignores an orphan override, valid or not, without an error', () => {
    const list = [appliance('a')];
    const effective = applyOverrides(list, { ghost: { quantity: 99 }, a: { quantity: 3 } });
    expect(effective).toEqual([{ ...list[0], quantity: 3, isExcluded: false }]);
    const outcome = compareScenario(
      list,
      { ghost: { powerWatts: -1 }, other: 'not an override' },
      { tariffPerKwh: 1500, billingPeriodDays: 30 }
    );
    expect(outcome).toEqual(
      compareScenario(list, {}, { tariffPerKwh: 1500, billingPeriodDays: 30 })
    );
    expect(outcome.ok).toBe(true);
  });
});

describe('own-property lookups (owner decision 1)', () => {
  const inheritedIds = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];

  it.each(inheritedIds)(
    'gives an Appliance with id %s its Baseline values when the map has no own key',
    (id) => {
      const base = appliance(id);
      expect(applyOverrides([base], {})).toEqual([{ ...base, isExcluded: false }]);
      // Even a map whose prototype carries an override for the id is read through own keys only.
      const inherited: OverrideMap = Object.create({ [id]: { quantity: 77, isExcluded: true } });
      expect(applyOverrides([base], inherited)).toEqual([{ ...base, isExcluded: false }]);
    }
  );

  it.each(inheritedIds)('uses the own value when the map has an own key %s', (id) => {
    const base = appliance(id);
    const own = mapWithOwnKey(id, { quantity: 8, isExcluded: true });
    expect(Object.prototype.hasOwnProperty.call(own, id)).toBe(true);
    expect(applyOverrides([base], own)).toEqual([{ ...base, quantity: 8, isExcluded: true }]);
  });

  it('reads an own __proto__ key made by JSON.parse', () => {
    const parsed: unknown = JSON.parse('{"__proto__": {"hoursPerDay": 2}}');
    expect(parsed).not.toBeNull();
    const map: OverrideMap = Object.fromEntries(Object.entries(Object(parsed)));
    expect(applyOverrides([appliance('__proto__')], map)[0]?.hoursPerDay).toBe(2);
  });

  it('does not read inherited values in compareScenario for an Appliance with id toString', () => {
    const list = [appliance('toString')];
    const settings = { tariffPerKwh: 1500, billingPeriodDays: 30 };
    const inherited: OverrideMap = Object.create({ toString: { isExcluded: true } });
    // A map with an inherited key is not a plain object, so it is rejected as a whole (decision 4).
    expect(compareScenario(list, inherited, settings).ok).toBe(false);
    const baseline = compareScenario(list, {}, settings);
    const own = compareScenario(list, mapWithOwnKey('toString', { isExcluded: true }), settings);
    expect(baseline.ok && baseline.value.simulatedEnergyKwh).toBe(
      baseline.ok && baseline.value.baselineEnergyKwh
    );
    expect(own.ok && own.value.simulatedEnergyKwh).toBe(0);
  });
});
