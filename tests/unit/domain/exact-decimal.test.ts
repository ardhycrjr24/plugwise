/**
 * Property 43 (Task 12.3; requirements 39.5, 37.10, 11.1; design §4.8, D-21): displayed energy
 * and cost strings agree with exact decimal arithmetic.
 *
 * The oracle is `tests/support/exact-decimal.ts` (scaled BigInt, no `Intl`). Percentage_Change
 * strings are not covered (39.5). Differences and saved values are formed from the unrounded
 * totals of the calculators, as the Comparison_Calculator does (16.7, 16.11); the Scenario engine
 * itself is not needed for that.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  calculateApplianceEnergy,
  calculateCost,
  calculateTotalCost,
  calculateTotalEnergy,
} from '@/domain/calculations';
import { formatCost, formatEnergy, type FormattedValue } from '@/domain/formatting/format';
import type { Appliance } from '@/domain/models/appliance';
import type { CalcOutcome, GuardedNumber } from '@/domain/models/calculation';
import type { ElectricitySettings } from '@/domain/models/settings';

import {
  DISPLAY_FRACTION_DIGITS,
  exactAbs,
  exactApplianceEnergyKwh,
  exactCompare,
  exactCost,
  exactFromNumber,
  exactNegate,
  exactSubtract,
  exactSum,
  formatExactCost,
  formatExactEnergy,
  isWithinRoundingWindow,
  type ExactDecimal,
} from '../../support/exact-decimal';
import { arbAppliance, arbBillingPeriodDays, arbSettings } from '../../support/arbitraries';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

// ---------------------------------------------------------------------------------------------
// Generators: datasets inside the Req 39 limits whose inputs have at most 2 fraction digits
// ---------------------------------------------------------------------------------------------

/** What a simulation changes about one Appliance (hours, days, quantity, exclusion). */
interface Patch {
  readonly hoursPerDay: number;
  readonly daysPerPeriod: number;
  readonly quantity: number;
  readonly isExcluded: boolean;
}

interface Dataset {
  readonly settings: ElectricitySettings;
  readonly baseline: readonly Appliance[];
  readonly simulated: readonly Appliance[];
}

/**
 * Appliances in two tiers. The "small" tier keeps totals and costs inside the Calculation_Limits
 * for up to 200 entries, so most datasets exercise the comparison; the "full" tier uses the whole
 * D-15 input range with a short list, which can also reach the limits and is then skipped.
 */
function arbTieredAppliance(billingPeriodDays: number): fc.Arbitrary<Appliance> {
  const small = fc
    .tuple(
      arbAppliance(billingPeriodDays),
      fc.integer({ min: 10, max: 100_000 }),
      fc.integer({ min: 1, max: 30 }),
      fc.integer({ min: 1, max: 10 })
    )
    .map(([appliance, hundredthsOfWatt, days, quantity]): Appliance => ({
      ...appliance,
      powerWatts: hundredthsOfWatt / 100,
      daysPerPeriod: Math.min(days, billingPeriodDays),
      quantity,
    }));
  return fc.oneof(
    { weight: 3, arbitrary: small },
    { weight: 1, arbitrary: arbAppliance(billingPeriodDays) }
  );
}

function arbPatch(billingPeriodDays: number): fc.Arbitrary<Patch> {
  return fc.record({
    hoursPerDay: fc.integer({ min: 1, max: 2_400 }).map((hundredths) => hundredths / 100),
    daysPerPeriod: fc.integer({ min: 1, max: billingPeriodDays }),
    quantity: fc.integer({ min: 1, max: 100 }),
    isExcluded: fc.boolean(),
  });
}

/** Tariff of 0 to 2,000 Rp/kWh (small) or the full D-15 range, so costs often stay in range. */
const arbDatasetTariff: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: 200_000 }).map((cents) => cents / 100) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 10_000_000 }).map((cents) => cents / 100) }
);

const arbDataset: fc.Arbitrary<Dataset> = fc
  .tuple(arbSettings, arbBillingPeriodDays, arbDatasetTariff)
  .chain(([settings, billingPeriodDays, tariffPerKwh]) =>
    fc
      .uniqueArray(arbTieredAppliance(billingPeriodDays), {
        selector: (appliance) => appliance.id,
        minLength: 1,
        maxLength: 200,
      })
      .chain((baseline) =>
        fc
          .array(arbPatch(billingPeriodDays), {
            minLength: baseline.length,
            maxLength: baseline.length,
          })
          .map((patches): Dataset => {
            const simulated = baseline.flatMap((appliance, index): Appliance[] => {
              const patch = patches[index];
              if (patch === undefined || patch.isExcluded) return [];
              return [
                {
                  ...appliance,
                  hoursPerDay: patch.hoursPerDay,
                  daysPerPeriod: patch.daysPerPeriod,
                  quantity: patch.quantity,
                },
              ];
            });
            return {
              settings: { ...settings, billingPeriodDays, tariffPerKwh },
              baseline,
              simulated,
            };
          })
      )
  );

// ---------------------------------------------------------------------------------------------
// Oracle helpers
// ---------------------------------------------------------------------------------------------

/** Display text of a format result; fails the check when there is none. */
function displayed(result: FormattedValue): string {
  return result.kind === 'error' ? '<error>' : result.text;
}

/** The finite number of a calculator outcome, or null for an error or an Out_Of_Range_Result. */
function finiteValue(outcome: CalcOutcome<GuardedNumber>): number | null {
  return outcome.ok && typeof outcome.value === 'number' ? outcome.value : null;
}

function exactTotalEnergy(appliances: readonly Appliance[]): ExactDecimal {
  return exactSum(appliances.map(exactApplianceEnergyKwh));
}

interface Counters {
  checked: number;
  skipped: number;
}

/**
 * Compares `formatEnergy`/`formatCost` of the unrounded `actual` with the exact oracle, unless the
 * exact value is within `1e-13 × S` of a display rounding boundary (D-21), which is skipped and
 * counted. `S` defaults to the magnitude of the exact value itself.
 */
function checkValue(
  kind: 'energy' | 'cost',
  label: string,
  actual: number,
  exact: ExactDecimal,
  counters: Counters,
  magnitude: ExactDecimal = exactAbs(exact)
): void {
  const digits = DISPLAY_FRACTION_DIGITS[kind];
  if (isWithinRoundingWindow(exact, digits, magnitude)) {
    counters.skipped += 1;
    return;
  }
  counters.checked += 1;
  const expected = kind === 'energy' ? formatExactEnergy(exact) : formatExactCost(exact);
  const actualText = displayed(kind === 'energy' ? formatEnergy(actual) : formatCost(actual));
  expect(actualText, `${label}: unrounded ${String(actual)}`).toBe(expected);
}

/** Larger of two exact magnitudes: S for differences and saved values (D-21). */
function exactMaxMagnitude(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const first = exactAbs(a);
  const second = exactAbs(b);
  return exactCompare(first, second) >= 0 ? first : second;
}

// ---------------------------------------------------------------------------------------------
// Property 43
// ---------------------------------------------------------------------------------------------

describe('Property 43: Displayed strings agree with exact decimal arithmetic', () => {
  // Feature: plugwise, Property 43: Displayed strings agree with exact decimal arithmetic
  // **Validates: Requirements 39.5, 37.10, 11.1**
  it('every formatted energy and cost string equals the exactly rounded exact result', () => {
    const counters: Counters = { checked: 0, skipped: 0 };
    let runs = 0;
    let datasetsInRange = 0;
    let datasetsOutOfRange = 0;
    let nonZeroDifferences = 0;

    fc.assert(
      fc.property(arbDataset, (dataset) => {
        runs += 1;
        const { settings, baseline, simulated } = dataset;
        const { tariffPerKwh, billingPeriodDays } = settings;

        const baselineEnergy = finiteValue(calculateTotalEnergy(baseline, billingPeriodDays));
        const simulatedEnergy = finiteValue(calculateTotalEnergy(simulated, billingPeriodDays));
        const baselineCost = finiteValue(calculateTotalCost(baseline, settings));
        const simulatedCost = finiteValue(calculateTotalCost(simulated, settings));
        const applianceEnergies = baseline.map((appliance) =>
          finiteValue(calculateApplianceEnergy(appliance, billingPeriodDays))
        );
        const applianceCosts = applianceEnergies.map((energy) =>
          energy === null ? null : finiteValue(calculateCost(energy, tariffPerKwh))
        );

        // Property 43 covers datasets that produce no Out_Of_Range_Result.
        if (
          baselineEnergy === null ||
          simulatedEnergy === null ||
          baselineCost === null ||
          simulatedCost === null ||
          applianceEnergies.some((energy) => energy === null) ||
          applianceCosts.some((cost) => cost === null)
        ) {
          datasetsOutOfRange += 1;
          return;
        }
        datasetsInRange += 1;

        // Per-Appliance energy and cost: S is the exact value's own magnitude.
        baseline.forEach((appliance, index) => {
          const energy = applianceEnergies[index];
          const cost = applianceCosts[index];
          if (energy === null || energy === undefined || cost === null || cost === undefined) {
            return;
          }
          const exactEnergy = exactApplianceEnergyKwh(appliance);
          checkValue('energy', `appliance ${appliance.id} energy`, energy, exactEnergy, counters);
          checkValue(
            'cost',
            `appliance ${appliance.id} cost`,
            cost,
            exactCost(exactEnergy, tariffPerKwh),
            counters
          );
        });

        // Totals and simulated totals.
        const exactBaselineEnergy = exactTotalEnergy(baseline);
        const exactSimulatedEnergy = exactTotalEnergy(simulated);
        const exactBaselineCost = exactCost(exactBaselineEnergy, tariffPerKwh);
        const exactSimulatedCost = exactCost(exactSimulatedEnergy, tariffPerKwh);
        checkValue(
          'energy',
          'baseline total energy',
          baselineEnergy,
          exactBaselineEnergy,
          counters
        );
        checkValue(
          'energy',
          'simulated total energy',
          simulatedEnergy,
          exactSimulatedEnergy,
          counters
        );
        checkValue('cost', 'baseline total cost', baselineCost, exactBaselineCost, counters);
        checkValue('cost', 'simulated total cost', simulatedCost, exactSimulatedCost, counters);

        // Differences and saved values: S = max(|Baseline value|, |simulated value|).
        const energyDifference = simulatedEnergy - baselineEnergy;
        const costDifference = simulatedCost - baselineCost;
        const exactEnergyDifference = exactSubtract(exactSimulatedEnergy, exactBaselineEnergy);
        const exactCostDifference = exactSubtract(exactSimulatedCost, exactBaselineCost);
        const energyMagnitude = exactMaxMagnitude(exactBaselineEnergy, exactSimulatedEnergy);
        const costMagnitude = exactMaxMagnitude(exactBaselineCost, exactSimulatedCost);
        checkValue(
          'energy',
          'energy difference',
          energyDifference,
          exactEnergyDifference,
          counters,
          energyMagnitude
        );
        checkValue(
          'energy',
          'energy saved',
          -energyDifference,
          exactNegate(exactEnergyDifference),
          counters,
          energyMagnitude
        );
        checkValue(
          'cost',
          'cost difference',
          costDifference,
          exactCostDifference,
          counters,
          costMagnitude
        );
        checkValue(
          'cost',
          'cost saved',
          -costDifference,
          exactNegate(exactCostDifference),
          counters,
          costMagnitude
        );
        if (exactEnergyDifference.units !== 0n) nonZeroDifferences += 1;
      }),
      { numRuns: 100 }
    );

    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    // The generator must produce mostly in-range datasets, and the exclusion window must be rare.
    expect(datasetsInRange).toBeGreaterThanOrEqual(60);
    expect(datasetsInRange + datasetsOutOfRange).toBe(runs);
    expect(counters.checked).toBeGreaterThanOrEqual(1_000);
    expect(counters.skipped).toBeLessThan(counters.checked / 10);
    expect(nonZeroDifferences).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Example checks of the oracle against the Formatter (reference values of Requirement 29)
// ---------------------------------------------------------------------------------------------

describe('exact oracle and Formatter on the reference values', () => {
  it('agree on the reference Baseline of 29.1 to 29.5', () => {
    const energy = exactFromNumber(138.6);
    expect(formatExactEnergy(energy)).toBe('138,60 kWh');
    expect(displayed(formatEnergy(138.6))).toBe('138,60 kWh');
    const cost = exactCost(energy, 1500);
    expect(formatExactCost(cost)).toBe('Rp207.900');
    expect(displayed(formatCost(138.6 * 1500))).toBe('Rp207.900');
  });

  it('agree on a difference and its saved value (29.7, 29.8)', () => {
    const difference = exactSubtract(exactFromNumber(78.6), exactFromNumber(138.6));
    expect(formatExactEnergy(difference)).toBe('-60,00 kWh');
    expect(formatExactEnergy(exactNegate(difference))).toBe('60,00 kWh');
    expect(displayed(formatEnergy(78.6 - 138.6))).toBe('-60,00 kWh');
    expect(formatExactCost(exactSubtract(exactFromNumber(117_900), exactFromNumber(207_900)))).toBe(
      '-Rp90.000'
    );
  });

  it('skips exact ties and keeps values one display unit away from a boundary', () => {
    const magnitude = exactFromNumber(0.125);
    expect(isWithinRoundingWindow(exactFromNumber(0.125), 2, magnitude)).toBe(true);
    expect(isWithinRoundingWindow(exactFromNumber(0.12), 2, exactFromNumber(0.12))).toBe(false);
    expect(isWithinRoundingWindow(exactFromNumber(2.5), 0, exactFromNumber(2.5))).toBe(true);
  });
});
