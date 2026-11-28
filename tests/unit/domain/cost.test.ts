/**
 * Tests of the Cost_Calculator (Task 11.3, design §4.1–§4.4.1; requirements 10.1–10.7, 7.4, 39.2,
 * 39.7) and Properties 5–8.
 *
 * Covers `calculateCost`, `calculateTotalCost` and the internal `checkCalculationTariff` /
 * `checkCalculationSettings` (imported from their own module, they are not in the barrel), with the
 * owner decisions of design §4.4.1:
 * - OD-01: `calculateCost` has no Appliance id, so its Out_Of_Range_Result has none either; the id
 *   of a per-Appliance cost is added by `buildBaselineSummary` (Task 11.2, tested by Task 11.4).
 * - OD-03: error precedence. OD-04: any finite tariff ≥ 0. OD-05: only `tariffPerKwh` and
 *   `billingPeriodDays` of the Settings are validated. OD-06: no partial sums.
 * Requirement 29 values are in `reference-cases.test.ts`; 37.8 and 37.11 are in `limits.test.ts`.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  calculateApplianceEnergy,
  calculateCost,
  calculateTotalCost,
  calculateTotalEnergy,
} from '@/domain/calculations';
import {
  checkCalculationSettings,
  checkCalculationTariff,
} from '@/domain/calculations/calculation-settings';
import { APPLIANCE_CATEGORIES, type Appliance } from '@/domain/models/appliance';
import type { CalcOutcome, GuardedNumber } from '@/domain/models/calculation';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { MAX_COST_IDR, MAX_ENERGY_KWH } from '@/domain/models/limits';
import { validateAppliance } from '@/domain/validation';
import {
  arbAppliance,
  arbApplianceList,
  arbInvalidValue,
  arbSettings,
  arbTariff,
  invalidValueCategories,
  type InvalidValueField,
} from '../../support/arbitraries';
import {
  exactApplianceEnergyKwh,
  exactCompare,
  exactCost,
  exactFromNumber,
  exactSum,
  type ExactDecimal,
} from '../../support/exact-decimal';
import { expectValueClose } from '../../support/tolerance';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

const TARIFF_MESSAGE = 'Tariff must be 0 or more.';
const BILLING_PERIOD_MESSAGE = 'Billing period must be a whole number of days from 1 to 366.';
const ENERGY_MESSAGE =
  'Energy must be a finite number of 0 kWh or more, or an out-of-range result.';

function numberOf(outcome: CalcOutcome<GuardedNumber>): number {
  if (outcome.ok && typeof outcome.value === 'number') {
    return outcome.value;
  }
  return expect.fail(`expected a number outcome, got ${JSON.stringify(outcome)}`);
}

function appliance(overrides: Partial<Appliance> = {}): Appliance {
  return {
    id: 'a-1',
    name: 'Test appliance',
    category: 'Other',
    powerWatts: 100,
    hoursPerDay: 2,
    daysPerPeriod: 10,
    quantity: 1,
    ...overrides,
  };
}

/** 50,000 W × 24 h × 366 days × 100 units: 43,920,000 kWh at billing period 366 (37.8). */
function upperBound(index: number): Appliance {
  return appliance({
    id: `upper-${index}`,
    powerWatts: 50_000,
    hoursPerDay: 24,
    daysPerPeriod: 366,
    quantity: 100,
  });
}

/** Any settings object; `overrides` may hold values of any type. */
function settings(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    tariffPerKwh: 1500,
    currency: 'IDR',
    billingPeriodDays: 30,
    isExampleTariff: true,
    ...overrides,
  };
}

function withoutKeys(
  source: Readonly<Record<string, unknown>>,
  ...keys: readonly string[]
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(source).filter(([key]) => !keys.includes(key)));
}

function exactToNumber(value: ExactDecimal): number {
  // The decimal text is converted by the engine with a single correct rounding.
  return Number(`${value.units}e-${value.scale}`);
}

function describeRun(input: unknown): string {
  return `input=${fc.stringify(input)}`;
}

// ---------------------------------------------------------------------------------------------
// checkCalculationTariff and checkCalculationSettings (OD-04, OD-05)
// ---------------------------------------------------------------------------------------------

describe('checkCalculationTariff', () => {
  const accepted: readonly { readonly name: string; readonly tariff: number }[] = [
    { name: '0', tariff: 0 },
    { name: '1500', tariff: 1500 },
    { name: '1.234 (more than two decimals)', tariff: 1.234 },
    { name: '0.001', tariff: 0.001 },
    { name: '100,000 (the Settings maximum)', tariff: 100_000 },
    { name: '150,000 (above the Settings maximum)', tariff: 150_000 },
    { name: 'Number.MAX_VALUE', tariff: Number.MAX_VALUE },
  ];

  it.each(accepted)('accepts $name', ({ tariff }) => {
    expect(checkCalculationTariff(tariff)).toEqual({ ok: true, value: tariff });
  });

  it('accepts -0 and normalizes it to +0 (8.7)', () => {
    const result = checkCalculationTariff(-0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.is(result.value, 0)).toBe(true);
    }
  });

  const rejected: readonly { readonly name: string; readonly tariff: unknown }[] = [
    { name: '-1', tariff: -1 },
    { name: '-0.01', tariff: -0.01 },
    { name: '-Number.MIN_VALUE', tariff: -Number.MIN_VALUE },
    { name: 'NaN', tariff: Number.NaN },
    { name: 'Infinity', tariff: Number.POSITIVE_INFINITY },
    { name: '-Infinity', tariff: Number.NEGATIVE_INFINITY },
    { name: 'a numeric string', tariff: '1500' },
    { name: 'an empty string', tariff: '' },
    { name: 'null', tariff: null },
    { name: 'undefined', tariff: undefined },
    { name: 'an object', tariff: { value: 1500 } },
    { name: 'an array', tariff: [1500] },
    { name: 'a boolean', tariff: true },
    { name: 'a bigint', tariff: 1500n },
  ];

  it.each(rejected)('rejects $name with the tariff message', ({ tariff }) => {
    expect(checkCalculationTariff(tariff)).toEqual({ ok: false, message: TARIFF_MESSAGE });
  });
});

const inheritedSettings: unknown = Object.create(settings());

describe('checkCalculationSettings', () => {
  it('returns only tariffPerKwh and billingPeriodDays', () => {
    expect(
      checkCalculationSettings(settings({ tariffPerKwh: 2.5, billingPeriodDays: 28 }))
    ).toEqual({
      ok: true,
      value: { tariffPerKwh: 2.5, billingPeriodDays: 28 },
    });
  });

  it('ignores currency and isExampleTariff (OD-05)', () => {
    expect(
      checkCalculationSettings({ tariffPerKwh: 0, billingPeriodDays: 366, currency: 5 })
    ).toEqual({ ok: true, value: { tariffPerKwh: 0, billingPeriodDays: 366 } });
  });

  it('normalizes a -0 tariff', () => {
    const result = checkCalculationSettings(settings({ tariffPerKwh: -0 }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.is(result.value.tariffPerKwh, 0)).toBe(true);
    }
  });

  it('reports only the failing field', () => {
    expect(checkCalculationSettings(settings({ tariffPerKwh: -1 }))).toEqual({
      ok: false,
      errors: { tariffPerKwh: TARIFF_MESSAGE },
    });
    expect(checkCalculationSettings(settings({ billingPeriodDays: 0 }))).toEqual({
      ok: false,
      errors: { billingPeriodDays: BILLING_PERIOD_MESSAGE },
    });
  });

  it('reports both fields when both fail', () => {
    expect(
      checkCalculationSettings(settings({ tariffPerKwh: 'x', billingPeriodDays: 367 }))
    ).toEqual({
      ok: false,
      errors: { tariffPerKwh: TARIFF_MESSAGE, billingPeriodDays: BILLING_PERIOD_MESSAGE },
    });
  });

  const nonObjects: readonly { readonly name: string; readonly value: unknown }[] = [
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'an array', value: [settings()] },
    { name: 'a number', value: 5 },
    { name: 'a string', value: 'settings' },
    { name: 'a boolean', value: true },
    { name: 'an empty object', value: {} },
    { name: 'an object with an inherited tariff', value: inheritedSettings },
  ];

  it.each(nonObjects)('fails both fields for $name', ({ value }) => {
    expect(checkCalculationSettings(value)).toEqual({
      ok: false,
      errors: { tariffPerKwh: TARIFF_MESSAGE, billingPeriodDays: BILLING_PERIOD_MESSAGE },
    });
  });
});

// ---------------------------------------------------------------------------------------------
// calculateCost
// ---------------------------------------------------------------------------------------------

describe('calculateCost', () => {
  it('multiplies the energy by the tariff without rounding (10.1)', () => {
    expect(calculateCost(138.6, 1500)).toEqual({ ok: true, value: 207_900 });
    expectValueClose(numberOf(calculateCost(0.004, 1500)), 6);
  });

  it('returns 0 for 0 kWh and for tariff 0 (10.1)', () => {
    expect(calculateCost(0, 1500)).toEqual({ ok: true, value: 0 });
    expect(calculateCost(138.6, 0)).toEqual({ ok: true, value: 0 });
  });

  it('returns +0 for a -0 energy', () => {
    expect(Object.is(numberOf(calculateCost(-0, 1500)), 0)).toBe(true);
  });

  describe('OD-04: any finite tariff of 0 or more', () => {
    it('accepts a tariff of 150,000 and returns the exact product', () => {
      const cost = numberOf(calculateCost(2, 150_000));
      expectValueClose(cost, 300_000);
      expect(cost).toBe(300_000);
    });

    it('accepts a tariff with more than two decimals (1.234)', () => {
      expectValueClose(numberOf(calculateCost(2, 1.234)), 2.468);
    });

    it('accepts calculateCost(1, 0.001) and calculateCost(1, 100000.01) as numbers', () => {
      expectValueClose(numberOf(calculateCost(1, 0.001)), 0.001);
      expectValueClose(numberOf(calculateCost(1, 100_000.01)), 100_000.01);
    });

    it('accepts tariff 0 (cost 0)', () => {
      expect(calculateCost(5, 0)).toEqual({ ok: true, value: 0 });
    });

    it('accepts tariff -0 and returns +0', () => {
      const outcome = calculateCost(5, -0);
      expect(outcome).toEqual({ ok: true, value: 0 });
      expect(Object.is(numberOf(outcome), 0)).toBe(true);
    });

    const invalidTariffs: readonly { readonly name: string; readonly tariff: unknown }[] = [
      { name: 'a negative number', tariff: -1 },
      { name: 'a tiny negative number', tariff: -0.001 },
      { name: 'NaN', tariff: Number.NaN },
      { name: 'Infinity', tariff: Number.POSITIVE_INFINITY },
      { name: '-Infinity', tariff: Number.NEGATIVE_INFINITY },
      { name: 'a numeric string', tariff: '1500' },
      { name: 'null', tariff: null },
      { name: 'undefined', tariff: undefined },
      { name: 'an object', tariff: {} },
      { name: 'an array', tariff: [1500] },
    ];

    it.each(invalidTariffs)('returns invalidTariff for $name', ({ tariff }) => {
      expect(calculateCost(10, tariff)).toEqual({
        ok: false,
        error: { kind: 'invalidTariff', message: TARIFF_MESSAGE },
      });
    });

    it('still enforces MAX_COST_IDR: 43,920,000 kWh × 100,000 is out of range', () => {
      expect(calculateCost(43_920_000, 100_000)).toEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxCostIdr' },
      });
    });

    it('enforces MAX_COST_IDR for a tariff above the Settings maximum', () => {
      expect(calculateCost(1e7, 150_000)).toEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxCostIdr' },
      });
    });

    it('keeps a cost exactly equal to MAX_COST_IDR as a number (37.11)', () => {
      expect(calculateCost(1e7, 100_000)).toEqual({ ok: true, value: MAX_COST_IDR });
      expect(calculateCost(MAX_COST_IDR, 1)).toEqual({ ok: true, value: MAX_COST_IDR });
      expect(calculateCost(MAX_COST_IDR + 1, 1)).toEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxCostIdr' },
      });
    });

    it('turns a non-finite product into an out-of-range result', () => {
      expect(calculateCost(Number.MAX_VALUE, Number.MAX_VALUE)).toEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxCostIdr' },
      });
    });
  });

  describe('OD-01: the Out_Of_Range_Result of a plain energy number has no applianceId', () => {
    it('yields { field, limit } for the 37.8 Appliance energy at tariff 100,000', () => {
      // `calculateCost` takes an energy value and a tariff, not an Appliance, so it has no id to
      // carry. `buildBaselineSummary` (Task 11.2, tested by Task 11.4) adds the per-Appliance id.
      const energy = numberOf(calculateApplianceEnergy(upperBound(0), 366));
      const outcome = calculateCost(energy, 100_000);
      expect(outcome).toStrictEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxCostIdr' },
      });
    });
  });

  describe('out-of-range energy as input (39.7, OD-06)', () => {
    it.each(['maxEnergyKwh', 'maxCostIdr', 'percentageNotFinite'] as const)(
      'propagates the limit %s',
      (limit) => {
        expect(
          calculateCost({ kind: 'outOfRange', field: 'applianceEnergyKwh', limit }, 1500)
        ).toStrictEqual({
          ok: true,
          value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit },
        });
      }
    );

    it('propagates the applianceId and the category, and names the requested field', () => {
      const energy = {
        kind: 'outOfRange',
        field: 'applianceEnergyKwh',
        limit: 'maxEnergyKwh',
        applianceId: 'big-1',
        category: 'Cooling',
      };
      expect(calculateCost(energy, 1500, 'categoryEnergyKwh')).toStrictEqual({
        ok: true,
        value: {
          kind: 'outOfRange',
          field: 'categoryEnergyKwh',
          limit: 'maxEnergyKwh',
          applianceId: 'big-1',
          category: 'Cooling',
        },
      });
    });

    it('drops an applianceId that is not a string and a category that is not known', () => {
      const energy = {
        kind: 'outOfRange',
        limit: 'maxEnergyKwh',
        applianceId: 42,
        category: 'Garden',
      };
      expect(calculateCost(energy, 1500)).toStrictEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxEnergyKwh' },
      });
    });

    it('accepts every known category', () => {
      for (const category of APPLIANCE_CATEGORIES) {
        const outcome = calculateCost({ kind: 'outOfRange', limit: 'maxEnergyKwh', category }, 1);
        expect(outcome).toStrictEqual({
          ok: true,
          value: {
            kind: 'outOfRange',
            field: 'applianceEstimatedCost',
            limit: 'maxEnergyKwh',
            category,
          },
        });
      }
    });

    it('returns an out-of-range cost even at tariff 0', () => {
      expect(calculateCost({ kind: 'outOfRange', limit: 'maxEnergyKwh' }, 0)).toStrictEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'applianceEstimatedCost', limit: 'maxEnergyKwh' },
      });
    });

    it('does not turn a number that depends on no out-of-range value into one', () => {
      expect(calculateCost(10, 1500)).toEqual({ ok: true, value: 15_000 });
    });
  });

  describe('invalid energy (10.5)', () => {
    const invalidEnergies: readonly { readonly name: string; readonly energy: unknown }[] = [
      { name: 'a negative number', energy: -1 },
      { name: 'NaN', energy: Number.NaN },
      { name: 'Infinity', energy: Number.POSITIVE_INFINITY },
      { name: '-Infinity', energy: Number.NEGATIVE_INFINITY },
      { name: 'a numeric string', energy: '5' },
      { name: 'null', energy: null },
      { name: 'undefined', energy: undefined },
      { name: 'an empty object', energy: {} },
      { name: 'an array', energy: [5] },
      { name: 'a boolean', energy: true },
      { name: 'an object of another kind', energy: { kind: 'other', limit: 'maxEnergyKwh' } },
      { name: 'an out-of-range object without a limit', energy: { kind: 'outOfRange' } },
      {
        name: 'an out-of-range object with an unknown limit',
        energy: { kind: 'outOfRange', limit: 'huge' },
      },
    ];

    it.each(invalidEnergies)('returns invalidEnergy for $name', ({ energy }) => {
      expect(calculateCost(energy, 1500)).toEqual({
        ok: false,
        error: { kind: 'invalidEnergy', message: ENERGY_MESSAGE },
      });
    });
  });

  describe('OD-03: invalidTariff before invalidEnergy', () => {
    it('returns invalidTariff when the tariff and the energy are invalid', () => {
      expect(calculateCost(-1, -1)).toEqual({
        ok: false,
        error: { kind: 'invalidTariff', message: TARIFF_MESSAGE },
      });
      expect(calculateCost('x', Number.NaN)).toEqual({
        ok: false,
        error: { kind: 'invalidTariff', message: TARIFF_MESSAGE },
      });
    });

    it('returns invalidTariff when the tariff is invalid and the energy is out of range', () => {
      expect(
        calculateCost({ kind: 'outOfRange', limit: 'maxEnergyKwh', applianceId: 'big' }, -5)
      ).toEqual({ ok: false, error: { kind: 'invalidTariff', message: TARIFF_MESSAGE } });
    });
  });

  it('never throws, whatever the types', () => {
    const inputs: readonly unknown[] = [
      null,
      undefined,
      0,
      -1,
      'x',
      true,
      [],
      {},
      () => 1,
      Symbol('s'),
      1n,
    ];
    for (const energy of inputs) {
      for (const tariff of inputs) {
        expect(() => calculateCost(energy, tariff)).not.toThrow();
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------
// calculateTotalCost
// ---------------------------------------------------------------------------------------------

describe('calculateTotalCost', () => {
  it('returns 0 for an empty list (10.2)', () => {
    expect(calculateTotalCost([], settings())).toEqual({ ok: true, value: 0 });
  });

  it('multiplies the total energy by the tariff (10.2)', () => {
    expect(calculateTotalCost(DEMO_DATA.appliances, DEMO_DATA.settings)).toEqual({
      ok: true,
      value: 207_900,
    });
  });

  it('returns 0 at tariff 0, also for -0', () => {
    expect(calculateTotalCost(DEMO_DATA.appliances, settings({ tariffPerKwh: 0 }))).toEqual({
      ok: true,
      value: 0,
    });
    const outcome = calculateTotalCost(DEMO_DATA.appliances, settings({ tariffPerKwh: -0 }));
    expect(Object.is(numberOf(outcome), 0)).toBe(true);
  });

  it('does not modify its input', () => {
    const list = Object.freeze(DEMO_DATA.appliances.map((item) => Object.freeze({ ...item })));
    const frozenSettings = Object.freeze(settings());
    expect(() => calculateTotalCost(list, frozenSettings)).not.toThrow();
    expect(frozenSettings).toEqual(settings());
  });

  it('uses the billing period of the Settings to validate daysPerPeriod (6.7)', () => {
    const list = [appliance({ daysPerPeriod: 31 })];
    expect(calculateTotalCost(list, settings({ billingPeriodDays: 31 })).ok).toBe(true);
    const outcome = calculateTotalCost(list, settings({ billingPeriodDays: 30 }));
    expect(outcome).toEqual({
      ok: false,
      error: {
        kind: 'invalidAppliances',
        applianceErrors: { 'a-1': validateAppliance(list[0], { billingPeriodDays: 30 }).errors },
      },
    });
  });

  describe('OD-04 and OD-05: only tariffPerKwh and billingPeriodDays are validated', () => {
    const list = [appliance({ powerWatts: 1000, hoursPerDay: 1, daysPerPeriod: 1 })]; // 1 kWh

    it('accepts a tariff of 150,000 and a tariff of 1.234', () => {
      expect(calculateTotalCost(list, settings({ tariffPerKwh: 150_000 }))).toEqual({
        ok: true,
        value: 150_000,
      });
      expectValueClose(
        numberOf(calculateTotalCost(list, settings({ tariffPerKwh: 1.234 }))),
        1.234
      );
    });

    const unusedFields: readonly {
      readonly name: string;
      readonly value: Record<string, unknown>;
    }[] = [
      { name: "currency 'USD'", value: settings({ currency: 'USD' }) },
      { name: 'a missing currency', value: withoutKeys(settings(), 'currency') },
      { name: 'a currency that is not a string', value: settings({ currency: 5 }) },
      { name: "isExampleTariff 'x'", value: settings({ isExampleTariff: 'x' }) },
      { name: 'isExampleTariff 1', value: settings({ isExampleTariff: 1 }) },
      { name: 'a missing isExampleTariff', value: withoutKeys(settings(), 'isExampleTariff') },
      { name: 'extra unknown keys', value: settings({ theme: 'dark' }) },
    ];

    it.each(unusedFields)('still computes with $name', ({ value }) => {
      expect(calculateTotalCost(list, value)).toEqual({ ok: true, value: 1500 });
    });

    const invalidBillingPeriods: readonly { readonly name: string; readonly value: unknown }[] = [
      { name: '0', value: 0 },
      { name: '367', value: 367 },
      { name: '1.5', value: 1.5 },
      { name: 'NaN', value: Number.NaN },
      { name: 'a numeric string', value: '30' },
      { name: 'undefined', value: undefined },
    ];

    it.each(invalidBillingPeriods)(
      'returns invalidSettings keyed billingPeriodDays for $name',
      ({ value }) => {
        expect(calculateTotalCost(list, settings({ billingPeriodDays: value }))).toEqual({
          ok: false,
          error: { kind: 'invalidSettings', errors: { billingPeriodDays: BILLING_PERIOD_MESSAGE } },
        });
      }
    );

    it('accepts the billing periods 1 and 366', () => {
      expect(calculateTotalCost([], settings({ billingPeriodDays: 1 })).ok).toBe(true);
      expect(calculateTotalCost([], settings({ billingPeriodDays: 366 })).ok).toBe(true);
    });

    const invalidTariffs: readonly { readonly name: string; readonly value: unknown }[] = [
      { name: 'a negative tariff', value: -1 },
      { name: 'NaN', value: Number.NaN },
      { name: 'Infinity', value: Number.POSITIVE_INFINITY },
      { name: 'a numeric string', value: '1500' },
      { name: 'null', value: null },
      { name: 'a missing tariff', value: undefined },
    ];

    it.each(invalidTariffs)('returns invalidSettings keyed tariffPerKwh for $name', ({ value }) => {
      expect(calculateTotalCost(list, settings({ tariffPerKwh: value }))).toEqual({
        ok: false,
        error: { kind: 'invalidSettings', errors: { tariffPerKwh: TARIFF_MESSAGE } },
      });
    });

    it('returns both keys when the tariff and the billing period are invalid', () => {
      expect(
        calculateTotalCost(list, settings({ tariffPerKwh: -1, billingPeriodDays: 0 }))
      ).toEqual({
        ok: false,
        error: {
          kind: 'invalidSettings',
          errors: { tariffPerKwh: TARIFF_MESSAGE, billingPeriodDays: BILLING_PERIOD_MESSAGE },
        },
      });
    });

    const nonObjectSettings: readonly { readonly name: string; readonly value: unknown }[] = [
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'an array', value: [settings()] },
      { name: 'a number', value: 1500 },
      { name: 'a string', value: 'IDR' },
      { name: 'a boolean', value: false },
    ];

    it.each(nonObjectSettings)('returns both keys without throwing for $name', ({ value }) => {
      expect(calculateTotalCost(list, value)).toEqual({
        ok: false,
        error: {
          kind: 'invalidSettings',
          errors: { tariffPerKwh: TARIFF_MESSAGE, billingPeriodDays: BILLING_PERIOD_MESSAGE },
        },
      });
    });
  });

  describe('OD-03: invalidSettings before invalidAppliances', () => {
    it('returns only invalidSettings when the Settings and the Appliances are invalid', () => {
      const outcome = calculateTotalCost(
        [appliance({ powerWatts: 0 }), null],
        settings({ tariffPerKwh: -1 })
      );
      expect(outcome).toEqual({
        ok: false,
        error: { kind: 'invalidSettings', errors: { tariffPerKwh: TARIFF_MESSAGE } },
      });
    });

    it('returns only invalidSettings for null Settings and invalid Appliances', () => {
      expect(calculateTotalCost([null], null)).toEqual({
        ok: false,
        error: {
          kind: 'invalidSettings',
          errors: { tariffPerKwh: TARIFF_MESSAGE, billingPeriodDays: BILLING_PERIOD_MESSAGE },
        },
      });
    });
  });

  describe('invalid Appliances (10.6)', () => {
    it('returns the invalidAppliances error of the Energy_Calculator and no number', () => {
      const list: readonly unknown[] = [
        appliance({ id: 'ok' }),
        appliance({ id: 'bad', quantity: 0 }),
        7,
      ];
      const cost = calculateTotalCost(list, settings());
      expect(cost).toEqual(calculateTotalEnergy(list, 30));
      expect(cost.ok).toBe(false);
      expect(cost).not.toHaveProperty('value');
    });
  });

  describe('out-of-range propagation (39.7, OD-06)', () => {
    it('gives an out-of-range total cost with the energy limit when the total energy is out of range', () => {
      const list = Array.from({ length: 23 }, (_, index) => upperBound(index));
      const settingsOf366 = settings({ billingPeriodDays: 366, tariffPerKwh: 1500 });
      expect(calculateTotalEnergy(list, 366)).toEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'totalEnergyKwh', limit: 'maxEnergyKwh' },
      });
      expect(calculateTotalCost(list, settingsOf366)).toStrictEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'totalEstimatedCost', limit: 'maxEnergyKwh' },
      });
    });

    it('gives an out-of-range cost with the cost limit while the total energy stays a number', () => {
      const list = Array.from({ length: 22 }, (_, index) => upperBound(index));
      expect(calculateTotalEnergy(list, 366)).toEqual({ ok: true, value: 22 * 43_920_000 });
      expect(
        calculateTotalCost(list, settings({ billingPeriodDays: 366, tariffPerKwh: 1500 }))
      ).toStrictEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'totalEstimatedCost', limit: 'maxCostIdr' },
      });
    });

    it('keeps a total cost exactly equal to MAX_COST_IDR as a number (37.11)', () => {
      // 50,000 W × 20 h × 100 days × 100 units = 10,000,000 kWh; × 100,000 = 10^12 exactly.
      const exactly = appliance({
        powerWatts: 50_000,
        hoursPerDay: 20,
        daysPerPeriod: 100,
        quantity: 100,
      });
      expect(
        calculateTotalCost([exactly], settings({ billingPeriodDays: 100, tariffPerKwh: 100_000 }))
      ).toEqual({
        ok: true,
        value: MAX_COST_IDR,
      });
      expect(
        calculateTotalCost(
          [exactly],
          settings({ billingPeriodDays: 100, tariffPerKwh: 100_000.01 })
        )
      ).toStrictEqual({
        ok: true,
        value: { kind: 'outOfRange', field: 'totalEstimatedCost', limit: 'maxCostIdr' },
      });
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Properties 5–8
// ---------------------------------------------------------------------------------------------

/** Appliance fields that have an invalid-value generator (`id` has none; it stays valid). */
const INVALID_APPLIANCE_FIELDS: readonly InvalidValueField[] = [
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'description',
];

/** A valid Appliance with 1 to 7 fields replaced by invalid values, and the given id. */
function arbRejectedAppliance(
  billingPeriodDays: number,
  id: string
): fc.Arbitrary<Record<string, unknown>> {
  return fc
    .tuple(
      arbAppliance(billingPeriodDays),
      fc.subarray([...INVALID_APPLIANCE_FIELDS], { minLength: 1 })
    )
    .chain(([base, fields]) =>
      fc
        .tuple(...fields.map((field) => arbInvalidValue(field, { billingPeriodDays })))
        .map((values) => ({
          ...base,
          id,
          ...Object.fromEntries(fields.map((field, index) => [field, values[index]])),
        }))
    );
}

interface PoisonedCase {
  readonly settings: Record<string, unknown>;
  readonly list: readonly unknown[];
  /** Ids of the rejected entries, `bad-0` … */
  readonly rejectedIds: readonly string[];
}

function settingsOf(base: {
  tariffPerKwh: number;
  billingPeriodDays: number;
}): Record<string, unknown> {
  return { ...base, currency: 'IDR', isExampleTariff: false };
}

/** A valid list with 1–3 rejected entries inserted at random positions. */
const arbPoisonedCase: fc.Arbitrary<PoisonedCase> = arbSettings.chain((base) =>
  fc
    .tuple(
      arbApplianceList(base.billingPeriodDays, 0, 20),
      fc
        .integer({ min: 1, max: 3 })
        .chain((count) =>
          fc.tuple(
            ...Array.from({ length: count }, (_, index) =>
              arbRejectedAppliance(base.billingPeriodDays, `bad-${index}`)
            )
          )
        ),
      fc.array(fc.nat({ max: 20 }), { minLength: 3, maxLength: 3 })
    )
    .map(([valid, rejected, positions]) => {
      const list: unknown[] = [...valid];
      rejected.forEach((entry, index) => {
        list.splice((positions[index] ?? 0) % (list.length + 1), 0, entry);
      });
      return {
        settings: settingsOf(base),
        list,
        rejectedIds: rejected.map((_, index) => `bad-${index}`),
      };
    })
);

describe('Property 5: Invalid Appliances poison energy and cost results', () => {
  // Feature: plugwise, Property 5: Invalid Appliances poison energy and cost results
  // **Validates: Requirements 9.6, 9.7, 10.6**
  it('returns invalidAppliances keyed by exactly the rejected ids, with the Validator errors and no number', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbPoisonedCase, ({ settings: calculationSettings, list, rejectedIds }) => {
        const context = describeRun({ calculationSettings, list, rejectedIds });
        const billingPeriodDays = Number(calculationSettings['billingPeriodDays']);
        const expectedErrors = Object.fromEntries(
          rejectedIds.map((id) => {
            const entry = list.find(
              (item) => typeof item === 'object' && item !== null && 'id' in item && item.id === id
            );
            return [id, validateAppliance(entry, { billingPeriodDays }).errors];
          })
        );
        const expected = {
          ok: false,
          error: { kind: 'invalidAppliances', applianceErrors: expectedErrors },
        };

        const energy = calculateTotalEnergy(list, billingPeriodDays);
        const cost = calculateTotalCost(list, calculationSettings);
        expect(energy, context).toEqual(expected);
        expect(cost, context).toEqual(expected);
        expect(energy, context).not.toHaveProperty('value');
        expect(cost, context).not.toHaveProperty('value');
        if (!energy.ok && energy.error.kind === 'invalidAppliances') {
          expect(Object.keys(energy.error.applianceErrors).sort(), context).toEqual(
            [...rejectedIds].sort()
          );
        }

        // A single invalid Appliance gives the same error through calculateApplianceEnergy.
        const [firstId] = rejectedIds;
        const single = list.find(
          (item) => typeof item === 'object' && item !== null && 'id' in item && item.id === firstId
        );
        expect(calculateApplianceEnergy(single, billingPeriodDays), context).toEqual({
          ok: false,
          error: {
            kind: 'invalidAppliances',
            applianceErrors: {
              [String(firstId)]: validateAppliance(single, { billingPeriodDays }).errors,
            },
          },
        });
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

/**
 * Settings and a list whose results stay within the Calculation_Limits. The generated list is
 * shortened and the tariff capped (to two decimals) until the exact total energy is at most
 * 9e8 kWh and the exact total cost at most 9e11 Rp, so Properties 6 and 7 can compare numbers.
 */
interface InRangeCase {
  readonly settings: Record<string, unknown>;
  readonly tariffPerKwh: number;
  readonly list: Appliance[];
}

const COMFORTABLE_ENERGY_KWH = 9e8;
const COMFORTABLE_COST_IDR = 9e11;

function fitToLimits(
  base: { tariffPerKwh: number; billingPeriodDays: number },
  generated: readonly Appliance[]
): InRangeCase {
  const list: Appliance[] = [];
  let total: ExactDecimal = exactFromNumber(0);
  for (const item of generated) {
    const next = exactSum([total, exactApplianceEnergyKwh(item)]);
    if (exactCompare(next, exactFromNumber(COMFORTABLE_ENERGY_KWH)) > 0) break;
    total = next;
    list.push(item);
  }
  const energy = exactToNumber(total);
  const cappedTariff =
    energy > 0
      ? Math.min(base.tariffPerKwh, Math.floor((COMFORTABLE_COST_IDR / energy) * 100) / 100)
      : base.tariffPerKwh;
  return {
    settings: settingsOf({ ...base, tariffPerKwh: cappedTariff }),
    tariffPerKwh: cappedTariff,
    list,
  };
}

const arbInRangeCase: fc.Arbitrary<InRangeCase> = arbSettings.chain((base) =>
  arbApplianceList(base.billingPeriodDays).map((generated) => fitToLimits(base, generated))
);

describe('Property 6: Cost follows the tariff formula', () => {
  // Feature: plugwise, Property 6: Cost follows the tariff formula
  // **Validates: Requirements 10.1, 10.2, 7.4**
  it('gives energy × tariff per Appliance and in total (0 for an empty list), and a new tariff leaves energy unchanged', () => {
    let runs = 0;
    fc.assert(
      fc.property(
        arbInRangeCase,
        arbTariff,
        ({ settings: calculationSettings, tariffPerKwh, list }, otherTariff) => {
          const context = describeRun({ calculationSettings, list, otherTariff });
          const billingPeriodDays = Number(calculationSettings['billingPeriodDays']);
          const energies = list.map((item) =>
            numberOf(calculateApplianceEnergy(item, billingPeriodDays))
          );
          const totalEnergy = calculateTotalEnergy(list, billingPeriodDays);

          // Each Appliance: energy × tariff against the exact decimal product.
          list.forEach((item, index) => {
            const exact = exactCost(exactApplianceEnergyKwh(item), tariffPerKwh);
            const cost = numberOf(calculateCost(energies[index], tariffPerKwh));
            expectValueClose(cost, exactToNumber(exact));
          });

          // Total: the unrounded total energy × tariff; 0 for an empty list.
          const exactTotal = exactCost(
            exactSum(list.map((item) => exactApplianceEnergyKwh(item))),
            tariffPerKwh
          );
          const total = numberOf(calculateTotalCost(list, calculationSettings));
          expectValueClose(total, exactToNumber(exactTotal));
          expectValueClose(total, numberOf(totalEnergy) * tariffPerKwh);
          if (list.length === 0) {
            expect(Object.is(total, 0), context).toBe(true);
          }

          // Changing only the tariff leaves every energy value identical.
          const changed = calculateTotalCost(
            list,
            settingsOf({ billingPeriodDays, tariffPerKwh: otherTariff })
          );
          expect(changed.ok, context).toBe(true);
          expect(calculateTotalEnergy(list, billingPeriodDays), context).toEqual(totalEnergy);
          expect(
            list.map((item) => numberOf(calculateApplianceEnergy(item, billingPeriodDays))),
            context
          ).toEqual(energies);
          runs += 1;
        }
      ),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

describe('Property 7: Total cost equals the sum of per-Appliance costs', () => {
  // Feature: plugwise, Property 7: Total cost equals the sum of per-Appliance costs
  // **Validates: Requirements 10.3**
  it('matches the sum of the per-Appliance costs within 1e-13 × |expected|, exactly when expected is 0', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbInRangeCase, ({ settings: calculationSettings, tariffPerKwh, list }) => {
        const context = describeRun({ calculationSettings, list });
        const billingPeriodDays = Number(calculationSettings['billingPeriodDays']);
        const costs = list.map((item) =>
          numberOf(
            calculateCost(numberOf(calculateApplianceEnergy(item, billingPeriodDays)), tariffPerKwh)
          )
        );
        const expected = costs.reduce((sum, cost) => sum + cost, 0);
        const total = numberOf(calculateTotalCost(list, calculationSettings));
        expectValueClose(total, expected);
        if (expected === 0) {
          // A zero tariff or an empty list: exact equality, and no minus sign (8.7).
          expect(Object.is(total, 0), context).toBe(true);
        }
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

/** Invalid-tariff categories of the shared generators that stay invalid under OD-04. */
const INVALID_TARIFF_CATEGORIES = [
  'notANumber',
  'positiveInfinity',
  'negativeInfinity',
  'minusOne',
  'belowMinimum',
  'numericString',
  'null',
  'object',
  'whitespaceString',
] as const;

const tariffCategories = invalidValueCategories('tariffPerKwh');

/** Not a finite number ≥ 0: OD-04 treats tariffs above 100,000 or with many decimals as valid. */
const arbInvalidTariff: fc.Arbitrary<unknown> = fc.oneof(
  ...INVALID_TARIFF_CATEGORIES.map((category) => tariffCategories[category] ?? fc.constant(null)),
  fc.double({ max: -Number.MIN_VALUE, noNaN: true }),
  fc.constantFrom<unknown>(undefined, true, false, 5n, [], [1500])
);

/** A finite number ≥ 0, including values the Settings validation rejects (OD-04). */
const arbCalculationTariff: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(0, -0, 100_000, 100_000.01, 150_000, 1.234, 0.001) },
  { weight: 2, arbitrary: arbTariff },
  { weight: 3, arbitrary: fc.double({ min: 0, max: 1e7, noNaN: true }) }
);

const arbValidEnergy: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(0, -0, 43_920_000, MAX_ENERGY_KWH) },
  { weight: 4, arbitrary: fc.double({ min: 0, max: MAX_ENERGY_KWH, noNaN: true }) }
);

/** Not a finite number ≥ 0 and not an out-of-range result. */
const arbInvalidEnergy: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom<unknown>(
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
    '5',
    null,
    undefined,
    true,
    {},
    [],
    [5],
    { kind: 'outOfRange' },
    { kind: 'outOfRange', limit: 'unknownLimit' },
    { kind: 'other', limit: 'maxEnergyKwh' }
  ),
  fc.double({ max: -Number.MIN_VALUE, noNaN: true }),
  arbInvalidValue('powerWatts').filter(
    (value) => typeof value !== 'number' || value < 0 || !Number.isFinite(value)
  )
);

describe('Property 8: Invalid cost inputs return identified errors', () => {
  // Feature: plugwise, Property 8: Invalid cost inputs return identified errors
  // **Validates: Requirements 10.4, 10.5**
  it('returns invalidTariff or invalidEnergy, never a number, and never throws; tariffs beyond the Settings rules are valid (OD-04)', () => {
    // (a) An invalid tariff gives invalidTariff, with a valid or an invalid energy (OD-03).
    let tariffRuns = 0;
    fc.assert(
      fc.property(
        arbInvalidTariff,
        fc.oneof(arbValidEnergy, arbInvalidEnergy),
        (tariff, energy) => {
          const context = describeRun({ tariff, energy });
          const outcome = calculateCost(energy, tariff);
          expect(outcome, context).toEqual({
            ok: false,
            error: { kind: 'invalidTariff', message: TARIFF_MESSAGE },
          });
          expect(outcome, context).not.toHaveProperty('value');
          tariffRuns += 1;
        }
      ),
      { numRuns: 100 }
    );
    expect(tariffRuns).toBeGreaterThanOrEqual(MIN_RUNS);

    // (b) A valid tariff with an invalid energy gives invalidEnergy.
    let energyRuns = 0;
    fc.assert(
      fc.property(arbCalculationTariff, arbInvalidEnergy, (tariff, energy) => {
        const context = describeRun({ tariff, energy });
        const outcome = calculateCost(energy, tariff);
        expect(outcome, context).toEqual({
          ok: false,
          error: { kind: 'invalidEnergy', message: ENERGY_MESSAGE },
        });
        expect(outcome, context).not.toHaveProperty('value');
        energyRuns += 1;
      }),
      { numRuns: 100 }
    );
    expect(energyRuns).toBeGreaterThanOrEqual(MIN_RUNS);

    // (c) OD-04: a finite tariff ≥ 0 is never invalid, however large or precise.
    let acceptedRuns = 0;
    fc.assert(
      fc.property(arbCalculationTariff, arbValidEnergy, (tariff, energy) => {
        const context = describeRun({ tariff, energy });
        const outcome = calculateCost(energy, tariff);
        expect(outcome.ok, context).toBe(true);
        if (outcome.ok) {
          const product = energy * tariff;
          if (product <= MAX_COST_IDR) {
            expectValueClose(numberOf(outcome), product);
          } else {
            expect(outcome.value, context).toStrictEqual({
              kind: 'outOfRange',
              field: 'applianceEstimatedCost',
              limit: 'maxCostIdr',
            });
          }
        }
        acceptedRuns += 1;
      }),
      { numRuns: 100 }
    );
    expect(acceptedRuns).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

// Guards the generators of Property 8: every category it relies on is producible.
describe('Property 8 generators', () => {
  it('provide every invalid-tariff category used', () => {
    for (const category of INVALID_TARIFF_CATEGORIES) {
      expect(tariffCategories[category], category).toBeDefined();
    }
  });
});
