/**
 * Tests of the Comparison_Calculator (Task 13.2; design §5.3, §5.4, §4.4, §4.5, §4.7, §13.3;
 * requirements 16.4–16.12, 18.5, 29.6–29.9, 29.10 (comparison half), 29.13, 29.14, 39.6, 39.7,
 * 7.8; decisions D-9, D-10, D-11, OD-02 to OD-06, A-10).
 *
 * Scope:
 * - Reference cases 29.6–29.9, 29.13 and 29.14 are checked as numbers with the absolute tolerances
 *   of Requirement 29 (`expectReferenceClose`). The display strings ("-43,3%" and so on) belong to
 *   the Formatter tests of Task 12.3.
 * - Properties 27–31 compare `compareScenario` with a reference model written in this file with
 *   the exact decimal oracle of `tests/support/exact-decimal.ts`. It uses no production helper.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  applyOverrides,
  calculateApplianceEnergy,
  calculateTotalCost,
  calculateTotalEnergy,
  compareScenario,
  compareScenarios,
} from '@/domain/calculations';
import type { Appliance } from '@/domain/models/appliance';
import type {
  CalcOutcome,
  ComparisonResult,
  GuardedPercentage,
  ResultField,
} from '@/domain/models/calculation';
import { MAX_COST_IDR, MAX_ENERGY_KWH } from '@/domain/models/limits';
import type { ApplianceOverride, OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import {
  PROPERTY_NUM_RUNS,
  arbApplianceList,
  arbBillingPeriodDays,
  arbId,
  arbOverrideMap,
  arbSettings,
  arbTariff,
} from '../../support/arbitraries';
import {
  exactAbs,
  exactApplianceEnergyKwh,
  exactCompare,
  exactCost,
  exactFromNumber,
  exactNegate,
  exactSubtract,
  exactSum,
  type ExactDecimal,
} from '../../support/exact-decimal';
import {
  expectDifferenceClose,
  expectPercentClose,
  expectReferenceClose,
  expectValueClose,
  percentTolerance,
} from '../../support/tolerance';

// ---------------------------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------------------------

/** The Req 29 preamble: Tariff 1500, IDR, billing period 30. */
const REFERENCE_SETTINGS: ElectricitySettings = {
  tariffPerKwh: 1500,
  currency: 'IDR',
  billingPeriodDays: 30,
  isExampleTariff: true,
};

const AC: Appliance = {
  id: 'ref-ac',
  name: 'AC',
  category: 'Cooling',
  powerWatts: 500,
  hoursPerDay: 8,
  daysPerPeriod: 30,
  quantity: 1,
};
const LAPTOP: Appliance = {
  id: 'ref-laptop',
  name: 'Laptop',
  category: 'Computing',
  powerWatts: 65,
  hoursPerDay: 8,
  daysPerPeriod: 30,
  quantity: 1,
};
const LED_LAMP: Appliance = {
  id: 'ref-led-lamp',
  name: 'LED lamp',
  category: 'Lighting',
  powerWatts: 10,
  hoursPerDay: 10,
  daysPerPeriod: 30,
  quantity: 1,
};
const REFERENCE_BASELINE: readonly Appliance[] = [AC, LAPTOP, LED_LAMP];
/** Criterion 29.6: exactly one Override, AC `hoursPerDay` = 4. */
const REFERENCE_OVERRIDES: OverrideMap = { [AC.id]: { hoursPerDay: 4 } };

const RESULT_KEYS = [
  'baselineEnergyKwh',
  'simulatedEnergyKwh',
  'energyDifferenceKwh',
  'energySavedKwh',
  'energyPercentageDifference',
  'baselineEstimatedCost',
  'simulatedEstimatedCost',
  'costDifference',
  'costSaved',
  'costPercentageDifference',
] as const satisfies readonly ResultField[];

function resultOf(outcome: CalcOutcome<ComparisonResult>): ComparisonResult {
  return outcome.ok ? outcome.value : expect.fail(`expected ok, got ${JSON.stringify(outcome)}`);
}

function numberOf(value: GuardedPercentage, what: string): number {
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

function scenario(id: string, applianceOverrides: OverrideMap): Scenario {
  return {
    id,
    name: `Scenario ${id}`,
    description: '',
    applianceOverrides,
    createdAt: '2025-01-01T00:00:00.000Z',
  };
}

/**
 * The one cast of this file: feeds a value of the wrong type to a function that must reject it
 * (the calculators accept any value at run time, 4.4.1 OD-02).
 */
function wrongType<T>(value: unknown): T {
  return value as T;
}

function toNumber(value: ExactDecimal): number {
  return Number(value.units) / 10 ** value.scale;
}

// ---------------------------------------------------------------------------------------------
// Independent reference model (Property 27)
// ---------------------------------------------------------------------------------------------

type RefLimit = 'maxEnergyKwh' | 'maxCostIdr';
type RefValue =
  | { readonly kind: 'value'; readonly exact: ExactDecimal }
  | { readonly kind: 'outOfRange'; readonly limit: RefLimit };

interface RefPercentage {
  /** `null` when the exact Baseline is 0. */
  readonly percent: number | null;
}

interface ReferenceResult {
  readonly baselineEnergyKwh: RefValue;
  readonly simulatedEnergyKwh: RefValue;
  readonly energyDifferenceKwh: RefValue;
  readonly energySavedKwh: RefValue;
  readonly energyPercentageDifference: RefValue | RefPercentage;
  readonly baselineEstimatedCost: RefValue;
  readonly simulatedEstimatedCost: RefValue;
  readonly costDifference: RefValue;
  readonly costSaved: RefValue;
  readonly costPercentageDifference: RefValue | RefPercentage;
}

interface ScenarioInput {
  readonly settings: ElectricitySettings;
  readonly appliances: readonly Appliance[];
  readonly overrides: OverrideMap;
}

const ZERO: ExactDecimal = { units: 0n, scale: 0 };

function limited(exact: ExactDecimal, limitValue: number, limit: RefLimit): RefValue {
  return exactCompare(exactAbs(exact), exactFromNumber(limitValue)) > 0
    ? { kind: 'outOfRange', limit }
    : { kind: 'value', exact };
}

function referenceCost(energy: RefValue, tariff: number): RefValue {
  return energy.kind === 'outOfRange'
    ? energy
    : limited(exactCost(energy.exact, tariff), MAX_COST_IDR, 'maxCostIdr');
}

/** simulated − baseline; an out-of-range operand wins, the simulated one first (39.7, OD-03). */
function referenceDifference(simulated: RefValue, baseline: RefValue): RefValue {
  if (simulated.kind === 'outOfRange') return simulated;
  if (baseline.kind === 'outOfRange') return baseline;
  return { kind: 'value', exact: exactSubtract(simulated.exact, baseline.exact) };
}

function referenceSaved(difference: RefValue): RefValue {
  return difference.kind === 'outOfRange'
    ? difference
    : { kind: 'value', exact: exactNegate(difference.exact) };
}

function referencePercentage(simulated: RefValue, baseline: RefValue): RefValue | RefPercentage {
  if (simulated.kind === 'outOfRange') return simulated;
  if (baseline.kind === 'outOfRange') return baseline;
  if (baseline.exact.units === 0n) return { percent: null };
  const difference = exactSubtract(simulated.exact, baseline.exact);
  return { percent: (toNumber(difference) / toNumber(baseline.exact)) * 100 };
}

/** Loop over the Appliances, apply the override field by field, add up exact energies (§4.1). */
function referenceModel({ settings, appliances, overrides }: ScenarioInput): ReferenceResult {
  const overrideById = new Map(Object.entries(overrides));
  const baselineTerms: ExactDecimal[] = [];
  const simulatedTerms: ExactDecimal[] = [];
  for (const base of appliances) {
    baselineTerms.push(exactApplianceEnergyKwh(base));
    const override = overrideById.get(base.id);
    simulatedTerms.push(
      override?.isExcluded === true
        ? ZERO
        : exactApplianceEnergyKwh({
            powerWatts: base.powerWatts,
            hoursPerDay: override?.hoursPerDay ?? base.hoursPerDay,
            daysPerPeriod: override?.daysPerPeriod ?? base.daysPerPeriod,
            quantity: override?.quantity ?? base.quantity,
          })
    );
  }
  const baselineEnergy = limited(exactSum(baselineTerms), MAX_ENERGY_KWH, 'maxEnergyKwh');
  const simulatedEnergy = limited(exactSum(simulatedTerms), MAX_ENERGY_KWH, 'maxEnergyKwh');
  const baselineCost = referenceCost(baselineEnergy, settings.tariffPerKwh);
  const simulatedCost = referenceCost(simulatedEnergy, settings.tariffPerKwh);
  const energyDifference = referenceDifference(simulatedEnergy, baselineEnergy);
  const costDifference = referenceDifference(simulatedCost, baselineCost);
  return {
    baselineEnergyKwh: baselineEnergy,
    simulatedEnergyKwh: simulatedEnergy,
    energyDifferenceKwh: energyDifference,
    energySavedKwh: referenceSaved(energyDifference),
    energyPercentageDifference: referencePercentage(simulatedEnergy, baselineEnergy),
    baselineEstimatedCost: baselineCost,
    simulatedEstimatedCost: simulatedCost,
    costDifference,
    costSaved: referenceSaved(costDifference),
    costPercentageDifference: referencePercentage(simulatedCost, baselineCost),
  };
}

function isRefOutOfRange(value: RefValue | RefPercentage): value is RefValue & {
  readonly kind: 'outOfRange';
} {
  return 'kind' in value && value.kind === 'outOfRange';
}

function expectOutOfRange(
  actual: GuardedPercentage,
  field: ResultField,
  limit: RefLimit | 'percentageNotFinite',
  context: string
): void {
  expect(actual, context).toEqual({ kind: 'outOfRange', field, limit });
}

/** True when the reference says every one of the ten values is a number or null. */
function isInRange(reference: ReferenceResult): boolean {
  return RESULT_KEYS.every((key) => !isRefOutOfRange(reference[key]));
}

/** Compares all ten fields with the reference model within the D-21 tolerances. */
function expectMatchesReference(
  result: ComparisonResult,
  reference: ReferenceResult,
  context: string
): void {
  expect(Object.keys(result).sort(), context).toEqual([...RESULT_KEYS].sort());

  const checkValue = (
    key:
      | 'baselineEnergyKwh'
      | 'simulatedEnergyKwh'
      | 'baselineEstimatedCost'
      | 'simulatedEstimatedCost'
  ): void => {
    const expected = reference[key];
    const actual = result[key];
    if (isRefOutOfRange(expected)) {
      return expectOutOfRange(actual, key, expected.limit, `${key}: ${context}`);
    }
    if ('exact' in expected) {
      expectValueClose(numberOf(actual, `${key}: ${context}`), toNumber(expected.exact));
    }
  };
  checkValue('baselineEnergyKwh');
  checkValue('simulatedEnergyKwh');
  checkValue('baselineEstimatedCost');
  checkValue('simulatedEstimatedCost');

  const checkTriple = (
    baselineKey: 'baselineEnergyKwh' | 'baselineEstimatedCost',
    simulatedKey: 'simulatedEnergyKwh' | 'simulatedEstimatedCost',
    differenceKey: 'energyDifferenceKwh' | 'costDifference',
    savedKey: 'energySavedKwh' | 'costSaved',
    percentageKey: 'energyPercentageDifference' | 'costPercentageDifference'
  ): void => {
    const expectedDifference = reference[differenceKey];
    const expectedSaved = reference[savedKey];
    const expectedPercentage = reference[percentageKey];
    if (isRefOutOfRange(expectedDifference) && isRefOutOfRange(expectedSaved)) {
      expectOutOfRange(result[differenceKey], differenceKey, expectedDifference.limit, context);
      expectOutOfRange(result[savedKey], savedKey, expectedSaved.limit, context);
      if (isRefOutOfRange(expectedPercentage)) {
        expectOutOfRange(result[percentageKey], percentageKey, expectedPercentage.limit, context);
      }
      return;
    }
    if (
      !('exact' in expectedDifference) ||
      !('exact' in expectedSaved) ||
      !('percent' in expectedPercentage)
    ) {
      return expect.fail(`inconsistent reference model: ${context}`);
    }
    const baseline = numberOf(result[baselineKey], `${baselineKey}: ${context}`);
    const simulated = numberOf(result[simulatedKey], `${simulatedKey}: ${context}`);
    expectDifferenceClose(
      numberOf(result[differenceKey], `${differenceKey}: ${context}`),
      toNumber(expectedDifference.exact),
      baseline,
      simulated
    );
    expectDifferenceClose(
      numberOf(result[savedKey], `${savedKey}: ${context}`),
      toNumber(expectedSaved.exact),
      baseline,
      simulated
    );
    const actualPercentage = result[percentageKey];
    if (actualPercentage !== null && typeof actualPercentage !== 'number') {
      return expect.fail(`${percentageKey} is out of range: ${context}`);
    }
    expectPercentClose(actualPercentage, expectedPercentage.percent, baseline, simulated);
  };
  checkTriple(
    'baselineEnergyKwh',
    'simulatedEnergyKwh',
    'energyDifferenceKwh',
    'energySavedKwh',
    'energyPercentageDifference'
  );
  checkTriple(
    'baselineEstimatedCost',
    'simulatedEstimatedCost',
    'costDifference',
    'costSaved',
    'costPercentageDifference'
  );
}

// ---------------------------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------------------------

/** Most Appliances in a general case: keeps most totals and costs inside the 39.2 limits. */
const MAX_LIST_LENGTH = 6;

const arbGeneralInput: fc.Arbitrary<ScenarioInput> = arbSettings.chain((settings) =>
  arbApplianceList(settings.billingPeriodDays, 0, MAX_LIST_LENGTH).chain((appliances) =>
    arbOverrideMap(appliances, settings.billingPeriodDays).map((overrides) => ({
      settings,
      appliances,
      overrides,
    }))
  )
);

const TINY_APPLIANCE_FIELDS = {
  name: 'Tiny',
  category: 'Other',
  powerWatts: 0.1,
  hoursPerDay: 0.01,
  daysPerPeriod: 1,
  quantity: 1,
} as const;

/** A 10⁻⁶ kWh Baseline whose override multiplies it up to 2400 × the billing period (30.x). */
const arbTinyBaselineInput: fc.Arbitrary<ScenarioInput> = fc
  .tuple(
    arbId,
    arbBillingPeriodDays,
    arbTariff,
    fc.subarray(['hoursPerDay', 'daysPerPeriod', 'quantity'] as const, { minLength: 1 })
  )
  .map(([id, billingPeriodDays, tariffPerKwh, fields]) => {
    const full: Required<Pick<ApplianceOverride, 'hoursPerDay' | 'daysPerPeriod' | 'quantity'>> = {
      hoursPerDay: 24,
      daysPerPeriod: billingPeriodDays,
      quantity: 100,
    };
    const override = Object.fromEntries(fields.map((field) => [field, full[field]]));
    return {
      settings: { tariffPerKwh, currency: 'IDR', billingPeriodDays, isExampleTariff: false },
      appliances: [{ id, ...TINY_APPLIANCE_FIELDS }],
      overrides: { [id]: override },
    };
  });

/** General cases and tiny-Baseline cases (Property 30 asks for both). */
const arbScenarioInput: fc.Arbitrary<ScenarioInput> = fc.oneof(
  { weight: 4, arbitrary: arbGeneralInput },
  { weight: 1, arbitrary: arbTinyBaselineInput }
);

function contextOf(input: ScenarioInput): string {
  return JSON.stringify(input);
}

function compared(input: ScenarioInput): ComparisonResult {
  return resultOf(compareScenario(input.appliances, input.overrides, input.settings));
}

// ---------------------------------------------------------------------------------------------
// Reference cases of Requirement 29 (numbers only)
// ---------------------------------------------------------------------------------------------

describe('Requirement 29 reference cases (Comparison_Calculator, numeric)', () => {
  const outcome = (settings: ElectricitySettings = REFERENCE_SETTINGS): ComparisonResult =>
    resultOf(compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, settings));

  it('29.6: AC at 4 h gives simulated energies of 60, 15.6 and 3 kWh', () => {
    const effective = applyOverrides(REFERENCE_BASELINE, REFERENCE_OVERRIDES);
    const energies = effective.map((entry) => {
      const energy = calculateApplianceEnergy(
        {
          id: entry.id,
          name: entry.name,
          category: entry.category,
          powerWatts: entry.powerWatts,
          hoursPerDay: entry.hoursPerDay,
          daysPerPeriod: entry.daysPerPeriod,
          quantity: entry.quantity,
        },
        30
      );
      return energy.ok ? numberOf(energy.value, entry.name) : expect.fail(entry.name);
    });
    expectReferenceClose(energies[0] ?? Number.NaN, 60, 'kwh');
    expectReferenceClose(energies[1] ?? Number.NaN, 15.6, 'kwh');
    expectReferenceClose(energies[2] ?? Number.NaN, 3, 'kwh');
    expect(effective.map((entry) => entry.isExcluded)).toEqual([false, false, false]);
  });

  it('29.7: Baseline 138.6 kWh, simulated 78.6 kWh, difference −60 kWh, saved 60 kWh', () => {
    const result = outcome();
    expectReferenceClose(numberOf(result.baselineEnergyKwh, 'baseline'), 138.6, 'kwh');
    expectReferenceClose(numberOf(result.simulatedEnergyKwh, 'simulated'), 78.6, 'kwh');
    expectReferenceClose(numberOf(result.energyDifferenceKwh, 'difference'), -60, 'kwh');
    expectReferenceClose(numberOf(result.energySavedKwh, 'saved'), 60, 'kwh');
  });

  it('29.8: Baseline cost 207,900, simulated cost 117,900, difference −90,000, saved 90,000', () => {
    const result = outcome();
    expectReferenceClose(numberOf(result.baselineEstimatedCost, 'baseline'), 207_900, 'rp');
    expectReferenceClose(numberOf(result.simulatedEstimatedCost, 'simulated'), 117_900, 'rp');
    expectReferenceClose(numberOf(result.costDifference, 'difference'), -90_000, 'rp');
    expectReferenceClose(numberOf(result.costSaved, 'saved'), 90_000, 'rp');
  });

  it('29.9: both percentage differences are −43.290043… (−60 / 138.6 × 100)', () => {
    const result = outcome();
    expectReferenceClose(
      numberOf(result.energyPercentageDifference, 'energy percentage'),
      -43.29004329004329,
      'percent'
    );
    expectReferenceClose(
      numberOf(result.costPercentageDifference, 'cost percentage'),
      -43.29004329004329,
      'percent'
    );
  });

  it('29.13: the reference Baseline input is left unmodified and still gives 138.6 kWh and 207,900', () => {
    const appliances: Appliance[] = REFERENCE_BASELINE.map((entry) => ({ ...entry }));
    const overrides: OverrideMap = { [AC.id]: { hoursPerDay: 4 } };
    const settings: ElectricitySettings = { ...REFERENCE_SETTINGS };
    const appliancesBefore = structuredClone(appliances);
    const overridesBefore = structuredClone(overrides);
    const settingsBefore = structuredClone(settings);

    resultOf(compareScenario(appliances, overrides, settings));

    expect(appliances).toEqual(appliancesBefore);
    expect(overrides).toEqual(overridesBefore);
    expect(settings).toEqual(settingsBefore);
    expect(appliances[0]?.hoursPerDay).toBe(8);
    const energy = calculateTotalEnergy(appliances, 30);
    expectReferenceClose(energy.ok ? numberOf(energy.value, 'energy') : Number.NaN, 138.6, 'kwh');
    const cost = calculateTotalCost(appliances, settings);
    expectReferenceClose(cost.ok ? numberOf(cost.value, 'cost') : Number.NaN, 207_900, 'rp');
  });

  it('29.14: at a Tariff of 0 the energy percentage stays and the cost values are 0 with a null percentage', () => {
    const result = outcome({ ...REFERENCE_SETTINGS, tariffPerKwh: 0 });
    expectReferenceClose(
      numberOf(result.energyPercentageDifference, 'energy percentage'),
      -43.29004329004329,
      'percent'
    );
    expectReferenceClose(numberOf(result.baselineEstimatedCost, 'baseline cost'), 0, 'rp');
    expectReferenceClose(numberOf(result.simulatedEstimatedCost, 'simulated cost'), 0, 'rp');
    expectReferenceClose(numberOf(result.costDifference, 'cost difference'), 0, 'rp');
    expect(result.costPercentageDifference).toBeNull();
  });

  it('29.10 (comparison half): an empty Baseline with no overrides gives zeros and null percentages', () => {
    const result = resultOf(compareScenario([], {}, REFERENCE_SETTINGS));
    expect(result).toEqual({
      baselineEnergyKwh: 0,
      simulatedEnergyKwh: 0,
      energyDifferenceKwh: 0,
      energySavedKwh: 0,
      energyPercentageDifference: null,
      baselineEstimatedCost: 0,
      simulatedEstimatedCost: 0,
      costDifference: 0,
      costSaved: 0,
      costPercentageDifference: null,
    });
    expect(Object.is(result.energySavedKwh, 0)).toBe(true);
    expect(Object.is(result.costSaved, 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Properties 27 to 31
// ---------------------------------------------------------------------------------------------

describe('Property 27: Comparison equals an independent reference model', () => {
  // Feature: plugwise, Property 27: Comparison equals an independent reference model
  // **Validates: Requirements 16.5, 16.12, 18.5**
  it('returns the ten keys of 16.12 with the values of the exact reference model', () => {
    let runs = 0;
    let inRangeRuns = 0;
    fc.assert(
      fc.property(arbScenarioInput, (input) => {
        runs += 1;
        const context = contextOf(input);
        const reference = referenceModel(input);
        if (isInRange(reference)) {
          inRangeRuns += 1;
        }
        expectMatchesReference(compared(input), reference, context);
        // 18.5: a Scenario saved with the same overrides gives the same result.
        const batch = compareScenarios(
          input.appliances,
          [scenario('s', input.overrides)],
          input.settings
        );
        expect(batch.ok && batch.value.byScenarioId['s'], context).toEqual(compared(input));
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(inRangeRuns).toBeGreaterThanOrEqual(50);
  });
});

const OVERRIDABLE_NUMERIC_KEYS = [
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'isExcluded',
] as const;

/** An override with a random subset of keys, every value equal to the Baseline value (16.6). */
function identityOverride(base: Appliance, keys: readonly string[]): ApplianceOverride {
  return {
    ...(keys.includes('hoursPerDay') ? { hoursPerDay: base.hoursPerDay } : {}),
    ...(keys.includes('daysPerPeriod') ? { daysPerPeriod: base.daysPerPeriod } : {}),
    ...(keys.includes('quantity') ? { quantity: base.quantity } : {}),
    ...(keys.includes('isExcluded') ? { isExcluded: false } : {}),
  };
}

/** Either no override at all, or overrides that restate Baseline values and `isExcluded: false`. */
const arbIdentityInput: fc.Arbitrary<ScenarioInput> = arbSettings.chain((settings) =>
  arbApplianceList(settings.billingPeriodDays, 0, MAX_LIST_LENGTH).chain((appliances) =>
    fc
      .oneof(
        fc.constant<readonly (readonly string[])[]>([]),
        fc.array(fc.subarray([...OVERRIDABLE_NUMERIC_KEYS], { minLength: 1 }), {
          minLength: appliances.length,
          maxLength: appliances.length,
        })
      )
      .map((keyLists) => ({
        settings,
        appliances,
        overrides: Object.fromEntries(
          keyLists.map((keys, index) => {
            const base = appliances[index] ?? expect.fail('missing Appliance');
            return [base.id, identityOverride(base, keys)];
          })
        ),
      }))
  )
);

describe('Property 28: Identity scenario changes nothing', () => {
  // Feature: plugwise, Property 28: Identity scenario changes nothing
  // **Validates: Requirements 16.6**
  it('gives simulated totals equal to the Baseline totals, differences of 0 and percentages of 0 or null', () => {
    let runs = 0;
    let runsWithOverrides = 0;
    fc.assert(
      fc.property(arbIdentityInput, (input) => {
        runs += 1;
        if (Object.keys(input.overrides).length > 0) {
          runsWithOverrides += 1;
        }
        const context = contextOf(input);
        const result = compared(input);
        const groups = [
          {
            baseline: result.baselineEnergyKwh,
            simulated: result.simulatedEnergyKwh,
            difference: result.energyDifferenceKwh,
            saved: result.energySavedKwh,
            percentage: result.energyPercentageDifference,
          },
          {
            baseline: result.baselineEstimatedCost,
            simulated: result.simulatedEstimatedCost,
            difference: result.costDifference,
            saved: result.costSaved,
            percentage: result.costPercentageDifference,
          },
        ];
        for (const { baseline, simulated, difference, saved, percentage } of groups) {
          if (typeof baseline !== 'number') {
            // An out-of-range Baseline makes every dependent value out of range (39.7).
            for (const dependent of [simulated, difference, saved, percentage]) {
              expect(dependent, context).toMatchObject({ kind: 'outOfRange' });
            }
            continue;
          }
          expect(simulated, context).toBe(baseline);
          expect(Object.is(difference, 0), context).toBe(true);
          expect(Object.is(saved, 0), context).toBe(true);
          expect(percentage === null ? null : Object.is(percentage, 0), context).toBe(
            baseline === 0 ? null : true
          );
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(runsWithOverrides).toBeGreaterThan(0);
  });
});

describe('Property 29: Differences are consistent with totals', () => {
  // Feature: plugwise, Property 29: Differences are consistent with totals
  // **Validates: Requirements 16.7**
  it('makes each difference equal to simulated minus baseline, and the cost difference equal to the energy difference times the Tariff', () => {
    let runs = 0;
    let checkedEnergy = 0;
    let checkedCost = 0;
    fc.assert(
      fc.property(arbScenarioInput, (input) => {
        runs += 1;
        const context = contextOf(input);
        const result = compared(input);
        const energyDifference = result.energyDifferenceKwh;
        const baselineEnergy = result.baselineEnergyKwh;
        const simulatedEnergy = result.simulatedEnergyKwh;
        if (
          typeof energyDifference === 'number' &&
          typeof baselineEnergy === 'number' &&
          typeof simulatedEnergy === 'number'
        ) {
          checkedEnergy += 1;
          expectDifferenceClose(
            energyDifference,
            simulatedEnergy - baselineEnergy,
            baselineEnergy,
            simulatedEnergy
          );
        }
        const costDifference = result.costDifference;
        const baselineCost = result.baselineEstimatedCost;
        const simulatedCost = result.simulatedEstimatedCost;
        if (
          typeof costDifference === 'number' &&
          typeof baselineCost === 'number' &&
          typeof simulatedCost === 'number'
        ) {
          checkedCost += 1;
          expectDifferenceClose(
            costDifference,
            simulatedCost - baselineCost,
            baselineCost,
            simulatedCost
          );
          expect(typeof energyDifference, context).toBe('number');
          if (typeof energyDifference === 'number') {
            expectDifferenceClose(
              costDifference,
              energyDifference * input.settings.tariffPerKwh,
              baselineCost,
              simulatedCost
            );
          }
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(checkedEnergy).toBeGreaterThanOrEqual(50);
    expect(checkedCost).toBeGreaterThanOrEqual(50);
  });
});

describe('Property 30: Percentages follow the formula and are null at zero Baseline', () => {
  // Feature: plugwise, Property 30: Percentages follow the formula and are null at zero Baseline
  // **Validates: Requirements 16.4, 16.9**
  it('is null exactly when the Baseline is 0 and otherwise follows ((S − B) / B) × 100 within the Percentage_Tolerance', () => {
    let runs = 0;
    let checkedEnergy = 0;
    let checkedCost = 0;
    fc.assert(
      fc.property(arbScenarioInput, (input) => {
        runs += 1;
        const context = contextOf(input);
        const result = compared(input);
        const pairs = [
          {
            baseline: result.baselineEnergyKwh,
            simulated: result.simulatedEnergyKwh,
            percentage: result.energyPercentageDifference,
          },
          {
            baseline: result.baselineEstimatedCost,
            simulated: result.simulatedEstimatedCost,
            percentage: result.costPercentageDifference,
          },
        ];
        const tolerances: number[] = [];
        const percentages: number[] = [];
        pairs.forEach(({ baseline, simulated, percentage }, index) => {
          if (typeof baseline !== 'number' || typeof simulated !== 'number') {
            return;
          }
          if (index === 0) checkedEnergy += 1;
          else checkedCost += 1;
          expect(percentage === null, `null exactly at a zero Baseline: ${context}`).toBe(
            baseline === 0
          );
          if (baseline === 0) {
            expect(percentage, context).toBeNull();
            return;
          }
          const value = numberOf(percentage, context);
          expect(Number.isFinite(value), context).toBe(true);
          expectPercentClose(value, ((simulated - baseline) / baseline) * 100, baseline, simulated);
          tolerances.push(percentTolerance(baseline, simulated));
          percentages.push(value);
        });
        if (
          input.settings.tariffPerKwh === 0 &&
          typeof result.baselineEnergyKwh === 'number' &&
          result.baselineEnergyKwh > 0
        ) {
          expect(result.costPercentageDifference, context).toBeNull();
        }
        // With a Tariff above 0 the cost percentage equals the energy percentage (16.9).
        if (input.settings.tariffPerKwh > 0 && percentages.length === 2) {
          const [energyPercentage = Number.NaN, costPercentage = Number.NaN] = percentages;
          const allowed = (tolerances[0] ?? 0) + (tolerances[1] ?? 0);
          expect(Math.abs(costPercentage - energyPercentage), context).toBeLessThanOrEqual(allowed);
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(checkedEnergy).toBeGreaterThanOrEqual(50);
    expect(checkedCost).toBeGreaterThanOrEqual(50);
  });
});

describe('Property 31: Saved values are exact negations', () => {
  // Feature: plugwise, Property 31: Saved values are exact negations
  // **Validates: Requirements 16.11**
  it('returns saved === −difference for energy and cost, both numbers or both out of range, and no −0', () => {
    let runs = 0;
    let numeric = 0;
    fc.assert(
      fc.property(arbScenarioInput, (input) => {
        runs += 1;
        const context = contextOf(input);
        const result = compared(input);
        const pairs = [
          { difference: result.energyDifferenceKwh, saved: result.energySavedKwh },
          { difference: result.costDifference, saved: result.costSaved },
        ];
        for (const { difference, saved } of pairs) {
          if (typeof difference === 'number') {
            numeric += 1;
            expect(typeof saved, context).toBe('number');
            expect(saved === -difference, context).toBe(true);
            expect(Object.is(saved, difference === 0 ? 0 : -difference), context).toBe(true);
            expect(Object.is(difference, -0), context).toBe(false);
            expect(Object.is(saved, -0), context).toBe(false);
          } else {
            expect(difference, context).toMatchObject({ kind: 'outOfRange' });
            expect(saved, context).toMatchObject({ kind: 'outOfRange', limit: difference.limit });
          }
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(numeric).toBeGreaterThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------------------------
// Examples: values, settings, tariff, orphans, exclusion
// ---------------------------------------------------------------------------------------------

const SETTINGS_30: ElectricitySettings = {
  tariffPerKwh: 1500,
  currency: 'IDR',
  billingPeriodDays: 30,
  isExampleTariff: false,
};

describe('compareScenario values', () => {
  it('returns exactly the ten keys of 16.12, all numbers or null for the reference case', () => {
    const result = resultOf(compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, SETTINGS_30));
    expect(Object.keys(result).sort()).toEqual([...RESULT_KEYS].sort());
  });

  it('counts an excluded Appliance as 0 in the simulation and keeps it in the Baseline (15.10)', () => {
    const result = resultOf(
      compareScenario(REFERENCE_BASELINE, { [AC.id]: { isExcluded: true } }, SETTINGS_30)
    );
    expectReferenceClose(numberOf(result.baselineEnergyKwh, 'baseline'), 138.6, 'kwh');
    expectReferenceClose(numberOf(result.simulatedEnergyKwh, 'simulated'), 18.6, 'kwh');
    expectReferenceClose(numberOf(result.energyDifferenceKwh, 'difference'), -120, 'kwh');
    expectReferenceClose(numberOf(result.baselineEstimatedCost, 'baseline cost'), 207_900, 'rp');
    expectReferenceClose(numberOf(result.simulatedEstimatedCost, 'simulated cost'), 27_900, 'rp');
  });

  it('gives 0 and 0 when every Appliance is excluded', () => {
    const overrides = Object.fromEntries(
      REFERENCE_BASELINE.map((entry) => [entry.id, { isExcluded: true }])
    );
    const result = resultOf(compareScenario(REFERENCE_BASELINE, overrides, SETTINGS_30));
    expect(result.simulatedEnergyKwh).toBe(0);
    expect(result.simulatedEstimatedCost).toBe(0);
    expectReferenceClose(
      numberOf(result.energyPercentageDifference, 'percentage'),
      -100,
      'percent'
    );
  });

  it('ignores an orphan override and returns no error (19.3)', () => {
    const withOrphan = compareScenario(
      REFERENCE_BASELINE,
      { ...REFERENCE_OVERRIDES, 'no-such-appliance': { quantity: 50, isExcluded: true } },
      SETTINGS_30
    );
    expect(withOrphan.ok).toBe(true);
    expect(withOrphan).toEqual(
      compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, SETTINGS_30)
    );
  });

  it('does not validate an orphan override, even a malformed one', () => {
    const outcome = compareScenario(
      REFERENCE_BASELINE,
      { ghost: { powerWatts: 1 }, ghost2: 'text', ghost3: null },
      SETTINGS_30
    );
    expect(outcome).toEqual(compareScenario(REFERENCE_BASELINE, {}, SETTINGS_30));
  });

  it('uses the single global tariff for the Baseline and the simulated cost (A-10, 7.8)', () => {
    for (const tariffPerKwh of [0, 1, 1500, 100_000]) {
      const result = resultOf(
        compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, { ...SETTINGS_30, tariffPerKwh })
      );
      expectValueClose(
        numberOf(result.baselineEstimatedCost, 'baseline cost'),
        numberOf(result.baselineEnergyKwh, 'baseline energy') * tariffPerKwh
      );
      expectValueClose(
        numberOf(result.simulatedEstimatedCost, 'simulated cost'),
        numberOf(result.simulatedEnergyKwh, 'simulated energy') * tariffPerKwh
      );
    }
  });

  it('treats an override that changes only isExcluded to false as no change', () => {
    const identity = compareScenario(
      REFERENCE_BASELINE,
      { [AC.id]: { isExcluded: false } },
      SETTINGS_30
    );
    expect(identity).toEqual(compareScenario(REFERENCE_BASELINE, {}, SETTINGS_30));
  });

  it('accepts an override map with a null prototype', () => {
    const map: Record<string, ApplianceOverride> = Object.create(null);
    map[AC.id] = { hoursPerDay: 4 };
    expect(compareScenario(REFERENCE_BASELINE, map, SETTINGS_30)).toEqual(
      compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, SETTINGS_30)
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Out-of-range propagation (39.7, OD-06)
// ---------------------------------------------------------------------------------------------

/** 23 Appliances at the upper bounds: 23 × 43,920,000 kWh is above 1,000,000,000 kWh. */
function maximumAppliances(count: number, quantity = 100): Appliance[] {
  return Array.from({ length: count }, (_, index) =>
    appliance(`max-${index}`, {
      powerWatts: 50_000,
      hoursPerDay: 24,
      daysPerPeriod: 366,
      quantity,
    })
  );
}

const SETTINGS_366: ElectricitySettings = { ...SETTINGS_30, billingPeriodDays: 366 };

describe('Out_Of_Range propagation (39.7, OD-06)', () => {
  it('makes the Baseline energy, the cost and every dependent value out of range, with the root limit', () => {
    const appliances = maximumAppliances(23);
    const allExcluded = Object.fromEntries(
      appliances.map((entry) => [entry.id, { isExcluded: true }])
    );
    const result = resultOf(compareScenario(appliances, allExcluded, SETTINGS_366));
    expect(result.baselineEnergyKwh).toEqual({
      kind: 'outOfRange',
      field: 'baselineEnergyKwh',
      limit: 'maxEnergyKwh',
    });
    expect(result.baselineEstimatedCost).toEqual({
      kind: 'outOfRange',
      field: 'baselineEstimatedCost',
      limit: 'maxEnergyKwh',
    });
    // The simulation does not depend on the out-of-range Baseline, so it stays numeric.
    expect(result.simulatedEnergyKwh).toBe(0);
    expect(result.simulatedEstimatedCost).toBe(0);
    for (const key of [
      'energyDifferenceKwh',
      'energySavedKwh',
      'energyPercentageDifference',
      'costDifference',
      'costSaved',
      'costPercentageDifference',
    ] as const) {
      expect(result[key]).toEqual({ kind: 'outOfRange', field: key, limit: 'maxEnergyKwh' });
    }
  });

  it('keeps the energy fields numbers when only the cost overflows (37.8)', () => {
    const appliances = maximumAppliances(1);
    const [only] = appliances;
    const result = resultOf(
      compareScenario(
        appliances,
        { [only?.id ?? '']: { quantity: 1 } },
        { ...SETTINGS_366, tariffPerKwh: 100_000 }
      )
    );
    expectReferenceClose(numberOf(result.baselineEnergyKwh, 'baseline'), 43_920_000, 'kwh');
    expectReferenceClose(numberOf(result.simulatedEnergyKwh, 'simulated'), 439_200, 'kwh');
    expectReferenceClose(numberOf(result.energyDifferenceKwh, 'difference'), -43_480_800, 'kwh');
    expectReferenceClose(numberOf(result.energySavedKwh, 'saved'), 43_480_800, 'kwh');
    expectReferenceClose(numberOf(result.energyPercentageDifference, 'percentage'), -99, 'percent');
    expect(result.baselineEstimatedCost).toEqual({
      kind: 'outOfRange',
      field: 'baselineEstimatedCost',
      limit: 'maxCostIdr',
    });
    expectReferenceClose(numberOf(result.simulatedEstimatedCost, 'simulated cost'), 4.392e10, 'rp');
    for (const key of ['costDifference', 'costSaved', 'costPercentageDifference'] as const) {
      expect(result[key]).toEqual({ kind: 'outOfRange', field: key, limit: 'maxCostIdr' });
    }
  });

  it('makes the simulated values out of range, and the simulated limit wins over the Baseline limit (OD-03)', () => {
    // Baseline: 23 × 439,200 kWh (in range) costing 1.01e12 Rp (above MAX_COST_IDR).
    // Simulated: quantity 100 gives 1.01e9 kWh (above MAX_ENERGY_KWH).
    const appliances = maximumAppliances(23, 1);
    const overrides = Object.fromEntries(appliances.map((entry) => [entry.id, { quantity: 100 }]));
    const result = resultOf(
      compareScenario(appliances, overrides, { ...SETTINGS_366, tariffPerKwh: 100_000 })
    );
    expectReferenceClose(numberOf(result.baselineEnergyKwh, 'baseline'), 10_101_600, 'kwh');
    expect(result.simulatedEnergyKwh).toEqual({
      kind: 'outOfRange',
      field: 'simulatedEnergyKwh',
      limit: 'maxEnergyKwh',
    });
    expect(result.baselineEstimatedCost).toEqual({
      kind: 'outOfRange',
      field: 'baselineEstimatedCost',
      limit: 'maxCostIdr',
    });
    expect(result.simulatedEstimatedCost).toEqual({
      kind: 'outOfRange',
      field: 'simulatedEstimatedCost',
      limit: 'maxEnergyKwh',
    });
    for (const key of [
      'energyDifferenceKwh',
      'energySavedKwh',
      'energyPercentageDifference',
      'costDifference',
      'costSaved',
      'costPercentageDifference',
    ] as const) {
      expect(result[key]).toEqual({ kind: 'outOfRange', field: key, limit: 'maxEnergyKwh' });
    }
  });

  it('propagates out-of-range values through compareScenarios for each Scenario', () => {
    const appliances = maximumAppliances(23);
    const outcome = compareScenarios(
      appliances,
      [scenario('s', { [appliances[0]?.id ?? '']: { isExcluded: true } })],
      SETTINGS_366
    );
    expect(outcome.ok && outcome.value.baseline.baselineEnergyKwh).toMatchObject({
      kind: 'outOfRange',
      limit: 'maxEnergyKwh',
    });
    expect(outcome.ok && outcome.value.byScenarioId['s']).toEqual(
      resultOf(
        compareScenario(
          appliances,
          { [appliances[0]?.id ?? '']: { isExcluded: true } },
          SETTINGS_366
        )
      )
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Settings, error precedence and error shapes
// ---------------------------------------------------------------------------------------------

const VALID_APPLIANCE = appliance('a', { daysPerPeriod: 10 });
const INVALID_APPLIANCE = { id: 'bad', name: '', category: 'Other' };

describe('Settings rules of the calculators (OD-04, OD-05)', () => {
  it.each([
    {
      name: 'currency and isExampleTariff absent',
      settings: { tariffPerKwh: 1500, billingPeriodDays: 30 },
    },
    {
      name: 'a tariff above the Settings cap of 100,000',
      settings: { tariffPerKwh: 150_000, billingPeriodDays: 30 },
    },
    {
      name: 'a tariff with three decimals',
      settings: { tariffPerKwh: 1.234, billingPeriodDays: 30 },
    },
    { name: 'a tariff of 0', settings: { tariffPerKwh: 0, billingPeriodDays: 30 } },
    { name: 'a tariff of -0', settings: { tariffPerKwh: -0, billingPeriodDays: 30 } },
    {
      name: 'a wrong currency',
      settings: { tariffPerKwh: 1, billingPeriodDays: 30, currency: 'USD' },
    },
  ])('accepts $name', ({ settings }) => {
    const outcome = compareScenario([VALID_APPLIANCE], {}, settings);
    expect(outcome.ok).toBe(true);
    expect(compareScenarios([VALID_APPLIANCE], [], settings).ok).toBe(true);
  });

  it('turns a -0 tariff into plain 0 costs', () => {
    const result = resultOf(
      compareScenario([VALID_APPLIANCE], {}, { tariffPerKwh: -0, billingPeriodDays: 30 })
    );
    expect(Object.is(result.baselineEstimatedCost, 0)).toBe(true);
  });

  it('computes cost with a tariff above the Settings cap as energy × tariff', () => {
    const result = resultOf(
      compareScenario([VALID_APPLIANCE], {}, { tariffPerKwh: 150_000, billingPeriodDays: 30 })
    );
    expectValueClose(
      numberOf(result.baselineEstimatedCost, 'cost'),
      numberOf(result.baselineEnergyKwh, 'energy') * 150_000
    );
  });

  it.each([
    {
      name: 'a negative tariff',
      settings: { tariffPerKwh: -1, billingPeriodDays: 30 },
      fields: ['tariffPerKwh'],
    },
    {
      name: 'a NaN tariff',
      settings: { tariffPerKwh: Number.NaN, billingPeriodDays: 30 },
      fields: ['tariffPerKwh'],
    },
    {
      name: 'an infinite tariff',
      settings: { tariffPerKwh: Infinity, billingPeriodDays: 30 },
      fields: ['tariffPerKwh'],
    },
    {
      name: 'a text tariff',
      settings: { tariffPerKwh: '1500', billingPeriodDays: 30 },
      fields: ['tariffPerKwh'],
    },
    {
      name: 'a billing period of 0',
      settings: { tariffPerKwh: 1, billingPeriodDays: 0 },
      fields: ['billingPeriodDays'],
    },
    {
      name: 'a billing period of 367',
      settings: { tariffPerKwh: 1, billingPeriodDays: 367 },
      fields: ['billingPeriodDays'],
    },
    {
      name: 'a fractional billing period',
      settings: { tariffPerKwh: 1, billingPeriodDays: 30.5 },
      fields: ['billingPeriodDays'],
    },
    {
      name: 'a missing billing period',
      settings: { tariffPerKwh: 1 },
      fields: ['billingPeriodDays'],
    },
    {
      name: 'both fields wrong',
      settings: { tariffPerKwh: -1, billingPeriodDays: 0 },
      fields: ['billingPeriodDays', 'tariffPerKwh'],
    },
  ])('rejects $name as invalidSettings keyed by the failing fields', ({ settings, fields }) => {
    for (const outcome of [
      compareScenario([VALID_APPLIANCE], {}, settings),
      compareScenarios([VALID_APPLIANCE], [], settings),
    ]) {
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) {
        expect(outcome.error.kind).toBe('invalidSettings');
        expect(
          outcome.error.kind === 'invalidSettings' && Object.keys(outcome.error.errors).sort()
        ).toEqual(fields);
      }
    }
  });

  it('reports the exact tariff message', () => {
    const outcome = compareScenario([], {}, { tariffPerKwh: -1, billingPeriodDays: 30 });
    expect(outcome).toEqual({
      ok: false,
      error: { kind: 'invalidSettings', errors: { tariffPerKwh: 'Tariff must be 0 or more.' } },
    });
  });
});

describe('Error precedence and shapes (OD-02, OD-03; owner decisions 2, 4, 5)', () => {
  const badSettings = { tariffPerKwh: -1, billingPeriodDays: 30 };
  const badOverrides = { a: { hoursPerDay: 0 } };

  it('reports invalidSettings before invalidAppliances and invalidOverrides', () => {
    const outcome = compareScenario(
      [INVALID_APPLIANCE, VALID_APPLIANCE],
      badOverrides,
      badSettings
    );
    expect(!outcome.ok && outcome.error.kind).toBe('invalidSettings');
  });

  it('reports invalidAppliances before invalidOverrides and keys the error by Appliance id', () => {
    const outcome = compareScenario(
      [INVALID_APPLIANCE, VALID_APPLIANCE],
      badOverrides,
      SETTINGS_30
    );
    expect(!outcome.ok && outcome.error.kind).toBe('invalidAppliances');
    expect(
      !outcome.ok &&
        outcome.error.kind === 'invalidAppliances' &&
        Object.keys(outcome.error.applianceErrors)
    ).toEqual(['bad']);
  });

  it('reports invalidOverrides last, keyed by Appliance id with the Validator field errors (decision 2)', () => {
    const outcome = compareScenario(
      [VALID_APPLIANCE],
      { a: { hoursPerDay: 0, powerWatts: 5 } },
      SETTINGS_30
    );
    expect(outcome.ok).toBe(false);
    if (outcome.ok || outcome.error.kind !== 'invalidOverrides') {
      return expect.fail(`expected invalidOverrides, got ${JSON.stringify(outcome)}`);
    }
    expect(Object.keys(outcome.error)).toEqual(['kind', 'overrideErrors']);
    expect(Object.keys(outcome.error.overrideErrors)).toEqual(['a']);
    expect(Object.keys(outcome.error.overrideErrors['a'] ?? {}).sort()).toEqual([
      'hoursPerDay',
      'powerWatts',
    ]);
  });

  it('checks daysPerPeriod overrides against the billing period of the Settings', () => {
    const outcome = compareScenario([VALID_APPLIANCE], { a: { daysPerPeriod: 31 } }, SETTINGS_30);
    expect(!outcome.ok && outcome.error.kind).toBe('invalidOverrides');
    expect(compareScenario([VALID_APPLIANCE], { a: { daysPerPeriod: 30 } }, SETTINGS_30).ok).toBe(
      true
    );
  });

  it('carries no Scenario id in the invalidOverrides error of compareScenarios (decision 2)', () => {
    const outcome = compareScenarios(
      [VALID_APPLIANCE],
      [scenario('scenario-id-xyz', { a: { quantity: 0 } })],
      SETTINGS_30
    );
    expect(!outcome.ok && outcome.error.kind).toBe('invalidOverrides');
    expect(JSON.stringify(outcome)).not.toContain('scenario-id-xyz');
    expect(
      !outcome.ok &&
        outcome.error.kind === 'invalidOverrides' &&
        Object.keys(outcome.error.overrideErrors)
    ).toEqual(['a']);
  });

  it.each([
    {
      name: 'a first Scenario with the hoursPerDay error',
      first: { a: { hoursPerDay: 0 } },
      second: { a: { quantity: 0 } },
      field: 'hoursPerDay',
    },
    {
      name: 'a first Scenario with the quantity error',
      first: { a: { quantity: 0 } },
      second: { a: { hoursPerDay: 0 } },
      field: 'quantity',
    },
  ])(
    'keeps the errors of the FIRST Scenario for the same Appliance id: $name (decision 3)',
    ({ first, second, field }) => {
      const outcome = compareScenarios(
        [VALID_APPLIANCE],
        [scenario('s1', first), scenario('s2', second)],
        SETTINGS_30
      );
      expect(outcome.ok).toBe(false);
      if (outcome.ok || outcome.error.kind !== 'invalidOverrides') {
        return expect.fail(`expected invalidOverrides, got ${JSON.stringify(outcome)}`);
      }
      expect(Object.keys(outcome.error.overrideErrors)).toEqual(['a']);
      expect(Object.keys(outcome.error.overrideErrors['a'] ?? {})).toEqual([field]);
    }
  );

  it('collects errors of different Appliances from different Scenarios without a partial result', () => {
    const other = appliance('b');
    const outcome = compareScenarios(
      [VALID_APPLIANCE, other],
      [
        scenario('ok', { a: { quantity: 3 } }),
        scenario('s1', { a: { quantity: 0 } }),
        scenario('s2', { b: { hoursPerDay: 25 } }),
      ],
      SETTINGS_30
    );
    expect(outcome.ok).toBe(false);
    expect(Object.keys(outcome)).toEqual(['ok', 'error']);
    expect(
      !outcome.ok &&
        outcome.error.kind === 'invalidOverrides' &&
        Object.keys(outcome.error.overrideErrors).sort()
    ).toEqual(['a', 'b']);
  });

  const notAnOverrideMap: readonly { readonly name: string; readonly value: unknown }[] = [
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'an array', value: [] },
    { name: 'an array of overrides', value: [{ hoursPerDay: 1 }] },
    { name: 'a string', value: 'a' },
    { name: 'a number', value: 5 },
    { name: 'a boolean', value: true },
    { name: 'a symbol', value: Symbol('map') },
    { name: 'a bigint', value: 10n },
    { name: 'a function', value: () => ({}) },
    { name: 'a Map', value: new Map([['a', { hoursPerDay: 1 }]]) },
    { name: 'a Date', value: new Date(0) },
    { name: 'an object with a custom prototype', value: Object.create({ a: { hoursPerDay: 1 } }) },
  ];

  it.each(notAnOverrideMap)(
    'rejects $name as the overrides argument under "(unknown)" (decision 4)',
    ({ value }) => {
      expect(compareScenario([VALID_APPLIANCE], value, SETTINGS_30)).toEqual({
        ok: false,
        error: {
          kind: 'invalidOverrides',
          overrideErrors: {
            '(unknown)': {
              overrides:
                'Overrides must be an object whose keys are Appliance ids and whose values are overrides.',
            },
          },
        },
      });
    }
  );

  it('rejects a non-map overrides argument even for an empty Baseline', () => {
    const outcome = compareScenario([], null, SETTINGS_30);
    expect(!outcome.ok && outcome.error.kind).toBe('invalidOverrides');
  });

  it('reports a non-map Scenario overrides value in compareScenarios under "(unknown)" (decision 4)', () => {
    const broken = { ...scenario('s', {}), applianceOverrides: wrongType<OverrideMap>(null) };
    const outcome = compareScenarios([VALID_APPLIANCE], [broken], SETTINGS_30);
    expect(
      !outcome.ok && outcome.error.kind === 'invalidOverrides' && outcome.error.overrideErrors
    ).toEqual({
      '(unknown)': {
        overrides:
          'Overrides must be an object whose keys are Appliance ids and whose values are overrides.',
      },
    });
  });

  it('validates an own key whose value is undefined and reports it as invalid (decision 5)', () => {
    const outcome = compareScenario([VALID_APPLIANCE], { a: undefined }, SETTINGS_30);
    expect(
      !outcome.ok &&
        outcome.error.kind === 'invalidOverrides' &&
        Object.keys(outcome.error.overrideErrors)
    ).toEqual(['a']);
    const batch = compareScenarios(
      [VALID_APPLIANCE],
      [scenario('s', { a: wrongType<ApplianceOverride>(undefined) })],
      SETTINGS_30
    );
    expect(!batch.ok && batch.error.kind).toBe('invalidOverrides');
  });

  it('skips an ABSENT key: the Appliance has no override and the result is valid (decision 5)', () => {
    const outcome = compareScenario([VALID_APPLIANCE], {}, SETTINGS_30);
    expect(outcome.ok).toBe(true);
  });

  it('rejects an own key with a non-object override value', () => {
    for (const value of [null, 5, 'x', [], true]) {
      const outcome = compareScenario([VALID_APPLIANCE], { a: value }, SETTINGS_30);
      expect(!outcome.ok && outcome.error.kind).toBe('invalidOverrides');
    }
  });

  it('reports an invalid override once when two Appliances share an id (OD-02 assumes unique ids)', () => {
    const outcome = compareScenario(
      [VALID_APPLIANCE, { ...VALID_APPLIANCE, name: 'Same id' }],
      { a: { quantity: 0 } },
      SETTINGS_30
    );
    expect(
      !outcome.ok && outcome.error.kind === 'invalidOverrides' && outcome.error.overrideErrors
    ).toEqual({
      a: { quantity: expect.any(String) },
    });
  });

  it('accepts an empty override object for an Appliance (valid, no change)', () => {
    expect(compareScenario([VALID_APPLIANCE], { a: {} }, SETTINGS_30)).toEqual(
      compareScenario([VALID_APPLIANCE], {}, SETTINGS_30)
    );
  });
});

// ---------------------------------------------------------------------------------------------
// compareScenarios
// ---------------------------------------------------------------------------------------------

describe('compareScenarios', () => {
  const scenarios: readonly Scenario[] = [
    scenario('half-ac', { [AC.id]: { hoursPerDay: 4 } }),
    scenario('no-laptop', { [LAPTOP.id]: { isExcluded: true }, ghost: { quantity: 2 } }),
    scenario('empty', {}),
  ];

  it('returns the Baseline fields of compareScenario and, per Scenario, the result of compareScenario', () => {
    const outcome = compareScenarios(REFERENCE_BASELINE, scenarios, SETTINGS_30);
    if (!outcome.ok) {
      return expect.fail(`expected ok, got ${JSON.stringify(outcome)}`);
    }
    const single = resultOf(compareScenario(REFERENCE_BASELINE, {}, SETTINGS_30));
    expect(outcome.value.baseline).toEqual({
      baselineEnergyKwh: single.baselineEnergyKwh,
      baselineEstimatedCost: single.baselineEstimatedCost,
    });
    expect(Object.keys(outcome.value.byScenarioId)).toEqual(['half-ac', 'no-laptop', 'empty']);
    for (const entry of scenarios) {
      expect(outcome.value.byScenarioId[entry.id]).toEqual(
        resultOf(compareScenario(REFERENCE_BASELINE, entry.applianceOverrides, SETTINGS_30))
      );
    }
  });

  it('uses the same global tariff for every Scenario (A-10)', () => {
    const settings = { ...SETTINGS_30, tariffPerKwh: 2500 };
    const outcome = compareScenarios(REFERENCE_BASELINE, scenarios, settings);
    if (!outcome.ok) {
      return expect.fail(`expected ok, got ${JSON.stringify(outcome)}`);
    }
    for (const result of Object.values(outcome.value.byScenarioId)) {
      expectValueClose(
        numberOf(result.simulatedEstimatedCost, 'simulated cost'),
        numberOf(result.simulatedEnergyKwh, 'simulated energy') * 2500
      );
      expectValueClose(
        numberOf(result.baselineEstimatedCost, 'baseline cost'),
        numberOf(result.baselineEnergyKwh, 'baseline energy') * 2500
      );
    }
  });

  it('returns an empty record for an empty Scenario list', () => {
    const outcome = compareScenarios(REFERENCE_BASELINE, [], SETTINGS_30);
    expect(outcome.ok && outcome.value.byScenarioId).toEqual({});
    expect(outcome.ok && outcome.value.baseline.baselineEnergyKwh).toBeCloseTo(138.6, 9);
  });

  it('lets the FIRST Scenario win when two Scenarios share an id, without leaking the second (decision 6)', () => {
    const first = scenario('dup', { [AC.id]: { hoursPerDay: 4 } });
    const second = scenario('dup', { [AC.id]: { isExcluded: true }, [LAPTOP.id]: { quantity: 9 } });
    const outcome = compareScenarios(REFERENCE_BASELINE, [first, second], SETTINGS_30);
    if (!outcome.ok) {
      return expect.fail(`expected ok, got ${JSON.stringify(outcome)}`);
    }
    expect(Object.keys(outcome.value.byScenarioId)).toEqual(['dup']);
    expect(outcome.value.byScenarioId['dup']).toEqual(
      resultOf(compareScenario(REFERENCE_BASELINE, first.applianceOverrides, SETTINGS_30))
    );
    const reversed = compareScenarios(REFERENCE_BASELINE, [second, first], SETTINGS_30);
    expect(reversed.ok && reversed.value.byScenarioId['dup']).toEqual(
      resultOf(compareScenario(REFERENCE_BASELINE, second.applianceOverrides, SETTINGS_30))
    );
  });

  it('still reports an invalid override of a later Scenario that repeats an id', () => {
    const outcome = compareScenarios(
      REFERENCE_BASELINE,
      [scenario('dup', {}), scenario('dup', { [AC.id]: { quantity: 0 } })],
      SETTINGS_30
    );
    expect(!outcome.ok && outcome.error.kind).toBe('invalidOverrides');
  });

  it('keeps a Scenario id of __proto__ as an own key of the record', () => {
    const outcome = compareScenarios(
      REFERENCE_BASELINE,
      [scenario('__proto__', { [AC.id]: { hoursPerDay: 4 } })],
      SETTINGS_30
    );
    if (!outcome.ok) {
      return expect.fail(`expected ok, got ${JSON.stringify(outcome)}`);
    }
    const record = outcome.value.byScenarioId;
    expect(Object.prototype.hasOwnProperty.call(record, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(Object.keys(record)).toEqual(['__proto__']);
    expect(Object.getOwnPropertyDescriptor(record, '__proto__')?.value).toEqual(
      resultOf(compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, SETTINGS_30))
    );
  });

  it('reports invalidSettings, then invalidAppliances, then invalidOverrides (OD-03)', () => {
    const badScenario = scenario('s', { a: { quantity: 0 } });
    const kind = (appliances: readonly unknown[], settings: unknown): string | undefined => {
      const outcome = compareScenarios(appliances, [badScenario], settings);
      return outcome.ok ? undefined : outcome.error.kind;
    };
    expect(kind([INVALID_APPLIANCE, VALID_APPLIANCE], { tariffPerKwh: -1 })).toBe(
      'invalidSettings'
    );
    expect(kind([INVALID_APPLIANCE, VALID_APPLIANCE], SETTINGS_30)).toBe('invalidAppliances');
    expect(kind([VALID_APPLIANCE], SETTINGS_30)).toBe('invalidOverrides');
  });

  it('returns no value with an error (no partial results)', () => {
    const outcome = compareScenarios(
      [VALID_APPLIANCE],
      [scenario('s', { a: { quantity: 0 } })],
      SETTINGS_30
    );
    expect(Object.keys(outcome)).toEqual(['ok', 'error']);
    expect('value' in outcome).toBe(false);
    const single = compareScenario([VALID_APPLIANCE], { a: { quantity: 0 } }, SETTINGS_30);
    expect(Object.keys(single)).toEqual(['ok', 'error']);
  });

  it('matches compareScenario for each of several random Scenarios (18.5)', () => {
    let runs = 0;
    fc.assert(
      fc.property(
        arbSettings.chain((settings) =>
          arbApplianceList(settings.billingPeriodDays, 0, 6).chain((appliances) =>
            fc
              .array(arbOverrideMap(appliances, settings.billingPeriodDays), { maxLength: 4 })
              .map((maps) => ({ settings, appliances, maps }))
          )
        ),
        ({ settings, appliances, maps }) => {
          runs += 1;
          const list = maps.map((map, index) => scenario(`s${index}`, map));
          const outcome = compareScenarios(appliances, list, settings);
          if (!outcome.ok) {
            return expect.fail(`expected ok: ${JSON.stringify({ settings, appliances, maps })}`);
          }
          expect(Object.keys(outcome.value.byScenarioId)).toEqual(list.map((entry) => entry.id));
          for (const entry of list) {
            expect(outcome.value.byScenarioId[entry.id]).toEqual(
              resultOf(compareScenario(appliances, entry.applianceOverrides, settings))
            );
          }
        }
      ),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------------------------
// Totality and non-mutation
// ---------------------------------------------------------------------------------------------

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      deepFreeze(child);
    }
  }
  return value;
}

const WEIRD_VALUES: readonly { readonly name: string; readonly value: unknown }[] = [
  { name: 'null', value: null },
  { name: 'undefined', value: undefined },
  { name: 'an empty array', value: [] },
  { name: 'an array of numbers', value: [1, 2] },
  { name: 'a number', value: 5 },
  { name: 'NaN', value: Number.NaN },
  { name: 'a string', value: 'text' },
  { name: 'a boolean', value: true },
  { name: 'a symbol', value: Symbol('weird') },
  { name: 'a bigint', value: 10n },
  { name: 'a function', value: () => 1 },
  { name: 'a Map', value: new Map() },
  { name: 'a Date', value: new Date(0) },
  { name: 'an empty object', value: {} },
];

describe('totality and non-mutation', () => {
  it.each(WEIRD_VALUES)('does not throw for $name as the settings argument', ({ value }) => {
    for (const outcome of [
      compareScenario([VALID_APPLIANCE], {}, value),
      compareScenarios([VALID_APPLIANCE], [], value),
    ]) {
      expect(outcome.ok).toBe(false);
      expect(
        !outcome.ok &&
          outcome.error.kind === 'invalidSettings' &&
          Object.keys(outcome.error.errors).sort()
      ).toEqual(['billingPeriodDays', 'tariffPerKwh']);
    }
  });

  it.each(WEIRD_VALUES)('does not throw for $name as the overrides argument', ({ value }) => {
    expect(() => compareScenario([VALID_APPLIANCE], value, SETTINGS_30)).not.toThrow();
  });

  it.each(WEIRD_VALUES)(
    'rejects $name as an Appliance in the list as invalidAppliances',
    ({ value }) => {
      for (const outcome of [
        compareScenario([value], {}, SETTINGS_30),
        compareScenarios([value], [], SETTINGS_30),
      ]) {
        expect(!outcome.ok && outcome.error.kind).toBe('invalidAppliances');
      }
    }
  );

  it.each(WEIRD_VALUES)(
    'does not throw for $name as an override value of an Appliance',
    ({ value }) => {
      expect(() => compareScenario([VALID_APPLIANCE], { a: value }, SETTINGS_30)).not.toThrow();
    }
  );

  it('does not mutate its inputs and accepts deeply frozen ones', () => {
    const appliances = REFERENCE_BASELINE.map((entry) => ({ ...entry }));
    const overrides: OverrideMap = { [AC.id]: { hoursPerDay: 4 }, ghost: { quantity: 2 } };
    const list = [scenario('s', overrides)];
    const settings = { ...SETTINGS_30 };
    const before = structuredClone({ appliances, overrides, list, settings });

    const first = compareScenario(appliances, overrides, settings);
    const batch = compareScenarios(appliances, list, settings);
    expect({ appliances, overrides, list, settings }).toEqual(before);

    deepFreeze(appliances);
    deepFreeze(overrides);
    deepFreeze(list);
    deepFreeze(settings);
    expect(compareScenario(appliances, overrides, settings)).toEqual(first);
    expect(compareScenarios(appliances, list, settings)).toEqual(batch);
  });

  it('returns a new result object on every call', () => {
    const one = compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, SETTINGS_30);
    const two = compareScenario(REFERENCE_BASELINE, REFERENCE_OVERRIDES, SETTINGS_30);
    expect(one).toEqual(two);
    expect(one).not.toBe(two);
  });
});
