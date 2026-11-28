/**
 * Tests of the calculation guards (Task 11.3, design §4.4, §4.4.1; requirements 39.2, 39.7, 10.7,
 * 37.11) and Property 9.
 *
 * Covers every export of `guards.ts`: `guardEnergy`, `guardCost`, `sumGuarded`, `multiplyGuarded`
 * and `percentageChange`, including the `-0` normalization, the upper-bound values, the
 * identification (`applianceId`, `category`) carried by an Out_Of_Range_Result, the OD-03
 * precedence of `percentageChange` and the OD-06 rule (no partial sums, dependants of an
 * Out_Of_Range_Result are Out_Of_Range_Results, everything else stays a number).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  calculateApplianceEnergy,
  calculateTotalCost,
  calculateTotalEnergy,
  guardCost,
  guardEnergy,
  multiplyGuarded,
  percentageChange,
  sumGuarded,
} from '@/domain/calculations';
import { APPLIANCE_CATEGORIES, type Appliance } from '@/domain/models/appliance';
import {
  isOutOfRange,
  type CalculationLimit,
  type GuardedNumber,
  type OutOfRangeResult,
  type ResultField,
} from '@/domain/models/calculation';
import {
  MAX_APPLIANCE_ENERGY_KWH,
  MAX_COST_IDR,
  MAX_ENERGY_KWH,
  MAX_TARIFF_PER_KWH,
} from '@/domain/models/limits';
import { arbId, arbTariff } from '../../support/arbitraries';
import { expectValueClose } from '../../support/tolerance';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

const LIMITS: readonly CalculationLimit[] = ['maxEnergyKwh', 'maxCostIdr', 'percentageNotFinite'];
const FIELDS: readonly ResultField[] = [
  'applianceEnergyKwh',
  'applianceEstimatedCost',
  'categoryEnergyKwh',
  'categorySharePercent',
  'costSharePercent',
  'totalEnergyKwh',
  'totalEstimatedCost',
  'energyDifferenceKwh',
  'costPercentageDifference',
];

/** Out_Of_Range_Result for tests that only need a limit. */
function outOfRange(
  limit: CalculationLimit,
  extra: Partial<OutOfRangeResult> = {}
): OutOfRangeResult {
  return { kind: 'outOfRange', field: 'applianceEnergyKwh', limit, ...extra };
}

/** True when `value` is the number `+0`, not `-0`. */
function isPositiveZero(value: unknown): boolean {
  return Object.is(value, 0);
}

// ---------------------------------------------------------------------------------------------
// guardEnergy and guardCost (39.2, 37.11)
// ---------------------------------------------------------------------------------------------

interface GuardCase {
  readonly name: string;
  readonly value: number;
  /** `true` when the value passes the guard unchanged. */
  readonly isAccepted: boolean;
}

describe.each([
  { name: 'guardEnergy', guard: guardEnergy, limit: 'maxEnergyKwh', max: MAX_ENERGY_KWH },
  { name: 'guardCost', guard: guardCost, limit: 'maxCostIdr', max: MAX_COST_IDR },
] as const)('$name', ({ guard, limit, max }) => {
  const cases: readonly GuardCase[] = [
    { name: '0', value: 0, isAccepted: true },
    { name: 'a small positive value', value: 1.5, isAccepted: true },
    { name: 'a negative value within the limit', value: -42.25, isAccepted: true },
    { name: 'the limit itself (37.11)', value: max, isAccepted: true },
    { name: 'the negative limit', value: -max, isAccepted: true },
    { name: 'one unit below the limit', value: max - 1, isAccepted: true },
    { name: 'one unit above the limit (37.11)', value: max + 1, isAccepted: false },
    { name: 'one unit below the negative limit', value: -max - 1, isAccepted: false },
    { name: 'twice the limit', value: max * 2, isAccepted: false },
    { name: 'NaN', value: Number.NaN, isAccepted: false },
    { name: 'Infinity', value: Number.POSITIVE_INFINITY, isAccepted: false },
    { name: '-Infinity', value: Number.NEGATIVE_INFINITY, isAccepted: false },
    { name: 'Number.MAX_VALUE', value: Number.MAX_VALUE, isAccepted: false },
  ];

  it.each(cases)('handles $name', ({ value, isAccepted }) => {
    const result = guard(value, 'totalEnergyKwh');
    if (isAccepted) {
      expect(result).toBe(value);
    } else {
      expect(result).toStrictEqual({ kind: 'outOfRange', field: 'totalEnergyKwh', limit });
    }
  });

  it('returns -0 as +0 (design §4.1)', () => {
    expect(isPositiveZero(guard(-0, 'totalEnergyKwh'))).toBe(true);
    expect(isPositiveZero(guard(0, 'totalEnergyKwh'))).toBe(true);
  });

  it('keeps the sign of a negative value that is not zero', () => {
    expect(guard(-3, 'totalEnergyKwh')).toBe(-3);
  });

  it('carries the applianceId and the category of the value', () => {
    expect(guard(max + 1, 'applianceEnergyKwh', { applianceId: 'a-1' })).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEnergyKwh',
      limit,
      applianceId: 'a-1',
    });
    expect(guard(Number.NaN, 'categoryEnergyKwh', { category: 'Cooling' })).toStrictEqual({
      kind: 'outOfRange',
      field: 'categoryEnergyKwh',
      limit,
      category: 'Cooling',
    });
    expect(
      guard(Number.POSITIVE_INFINITY, 'applianceEnergyKwh', {
        applianceId: 'a-2',
        category: 'Other',
      })
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEnergyKwh',
      limit,
      applianceId: 'a-2',
      category: 'Other',
    });
  });

  it('does not add identification to an accepted number', () => {
    expect(guard(5, 'applianceEnergyKwh', { applianceId: 'a-1' })).toBe(5);
  });
});

describe('guard limits of the models', () => {
  it('uses the Calculation_Limits of D-14', () => {
    expect(MAX_ENERGY_KWH).toBe(1_000_000_000);
    expect(MAX_COST_IDR).toBe(1_000_000_000_000);
  });

  it('accepts the largest valid Appliance_Energy and rejects its cost at the largest tariff', () => {
    expect(guardEnergy(MAX_APPLIANCE_ENERGY_KWH, 'applianceEnergyKwh')).toBe(43_920_000);
    expect(
      multiplyGuarded(MAX_APPLIANCE_ENERGY_KWH, MAX_TARIFF_PER_KWH, 'applianceEstimatedCost')
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEstimatedCost',
      limit: 'maxCostIdr',
    });
  });
});

// ---------------------------------------------------------------------------------------------
// sumGuarded (39.7, 9.3, OD-06)
// ---------------------------------------------------------------------------------------------

describe('sumGuarded', () => {
  it('sums an empty list to 0 (9.3)', () => {
    expect(sumGuarded([], 'totalEnergyKwh', guardEnergy)).toBe(0);
    expect(isPositiveZero(sumGuarded([], 'totalEstimatedCost', guardCost))).toBe(true);
  });

  it('sums numbers from left to right', () => {
    expect(sumGuarded([120, 15.6, 3], 'totalEnergyKwh', guardEnergy)).toBe(138.6);
  });

  it('returns +0 for a sum of negative zeros', () => {
    expect(isPositiveZero(sumGuarded([-0, -0], 'totalEnergyKwh', guardEnergy))).toBe(true);
  });

  it('keeps a sum exactly equal to the limit as a number (37.11)', () => {
    expect(
      sumGuarded([MAX_ENERGY_KWH / 2, MAX_ENERGY_KWH / 2], 'totalEnergyKwh', guardEnergy)
    ).toBe(MAX_ENERGY_KWH);
    expect(sumGuarded([MAX_COST_IDR], 'totalEstimatedCost', guardCost)).toBe(MAX_COST_IDR);
  });

  it('turns a finished sum above the limit into an Out_Of_Range_Result of the field', () => {
    expect(
      sumGuarded([MAX_ENERGY_KWH / 2, MAX_ENERGY_KWH / 2 + 1], 'totalEnergyKwh', guardEnergy)
    ).toStrictEqual({ kind: 'outOfRange', field: 'totalEnergyKwh', limit: 'maxEnergyKwh' });
    expect(sumGuarded([MAX_COST_IDR, 1], 'totalEstimatedCost', guardCost)).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxCostIdr',
    });
  });

  it('guards the finished sum, not every partial sum', () => {
    // 2e9 − 1.5e9 = 0.5e9 is within the limit although the first term alone is not.
    expect(
      sumGuarded([MAX_ENERGY_KWH * 2, -MAX_ENERGY_KWH * 1.5], 'totalEnergyKwh', guardEnergy)
    ).toBe(MAX_ENERGY_KWH / 2);
  });

  const first = outOfRange('maxCostIdr', { applianceId: 'first' });
  const second = outOfRange('maxEnergyKwh', { applianceId: 'second' });
  const outOfRangeCases: readonly {
    readonly name: string;
    readonly terms: readonly GuardedNumber[];
    readonly limit: CalculationLimit;
  }[] = [
    { name: 'at the start', terms: [first, 1, 2], limit: 'maxCostIdr' },
    { name: 'in the middle', terms: [1, first, 2], limit: 'maxCostIdr' },
    { name: 'at the end', terms: [1, 2, first], limit: 'maxCostIdr' },
    { name: 'alone', terms: [first], limit: 'maxCostIdr' },
    { name: 'twice (the first one wins)', terms: [1, first, second], limit: 'maxCostIdr' },
    {
      name: 'twice in reverse (the first one wins)',
      terms: [second, first],
      limit: 'maxEnergyKwh',
    },
  ];

  it.each(outOfRangeCases)(
    'returns the limit of the first Out_Of_Range term and no partial sum: $name',
    ({ terms, limit }) => {
      // The result names the dependent field and carries no identification of the term.
      expect(sumGuarded(terms, 'totalEnergyKwh', guardEnergy)).toStrictEqual({
        kind: 'outOfRange',
        field: 'totalEnergyKwh',
        limit,
      });
    }
  );
});

// ---------------------------------------------------------------------------------------------
// multiplyGuarded (39.7)
// ---------------------------------------------------------------------------------------------

describe('multiplyGuarded', () => {
  it('multiplies an energy by a tariff', () => {
    expect(multiplyGuarded(138.6, 1500, 'totalEstimatedCost')).toBe(207_900);
    expect(multiplyGuarded(0, 1500, 'totalEstimatedCost')).toBe(0);
  });

  it('returns +0 for a negative zero product', () => {
    expect(isPositiveZero(multiplyGuarded(-0, 1500, 'totalEstimatedCost'))).toBe(true);
    expect(isPositiveZero(multiplyGuarded(5, -0, 'totalEstimatedCost'))).toBe(true);
  });

  it('keeps a cost exactly equal to MAX_COST_IDR as a number (37.11)', () => {
    expect(multiplyGuarded(10_000_000, 100_000, 'totalEstimatedCost')).toBe(MAX_COST_IDR);
  });

  it('turns a product above MAX_COST_IDR into an Out_Of_Range_Result of the field', () => {
    expect(multiplyGuarded(10_000_001, 100_000, 'applianceEstimatedCost')).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEstimatedCost',
      limit: 'maxCostIdr',
    });
  });

  it('turns a non-finite product into an Out_Of_Range_Result', () => {
    expect(multiplyGuarded(Number.MAX_VALUE, 10, 'totalEstimatedCost')).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxCostIdr',
    });
  });

  it('propagates the limit and the applianceId of an Out_Of_Range energy (OD-01)', () => {
    const energy = outOfRange('maxEnergyKwh', { applianceId: 'big-1' });
    expect(multiplyGuarded(energy, 1500, 'applianceEstimatedCost')).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEstimatedCost',
      limit: 'maxEnergyKwh',
      applianceId: 'big-1',
    });
  });

  it('propagates the category of an Out_Of_Range energy', () => {
    const energy = outOfRange('maxEnergyKwh', { category: 'Cooling' });
    expect(multiplyGuarded(energy, 1500, 'categoryEnergyKwh')).toStrictEqual({
      kind: 'outOfRange',
      field: 'categoryEnergyKwh',
      limit: 'maxEnergyKwh',
      category: 'Cooling',
    });
  });

  it('propagates both identifications and adds none when the energy has none', () => {
    expect(
      multiplyGuarded(
        outOfRange('maxEnergyKwh', { applianceId: 'a', category: 'Other' }),
        0,
        'totalEstimatedCost'
      )
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxEnergyKwh',
      applianceId: 'a',
      category: 'Other',
    });
    expect(multiplyGuarded(outOfRange('maxEnergyKwh'), 1500, 'totalEstimatedCost')).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxEnergyKwh',
    });
  });

  it('keeps the root-cause limit of a propagated Out_Of_Range energy', () => {
    expect(multiplyGuarded(outOfRange('maxCostIdr'), 1, 'totalEstimatedCost')).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxCostIdr',
    });
  });
});

// ---------------------------------------------------------------------------------------------
// percentageChange (16.4, OD-03, OD-06)
// ---------------------------------------------------------------------------------------------

describe('percentageChange', () => {
  it('computes ((simulated − baseline) / baseline) × 100', () => {
    expect(percentageChange(150, 100, 'energyPercentageDifference')).toBe(50);
    expect(percentageChange(50, 100, 'energyPercentageDifference')).toBe(-50);
    expect(percentageChange(78.6, 138.6, 'energyPercentageDifference')).toBeCloseTo(
      -43.29004329,
      6
    );
  });

  it('returns +0 when nothing changes, also for a negative baseline (-0 normalization)', () => {
    expect(isPositiveZero(percentageChange(100, 100, 'energyPercentageDifference'))).toBe(true);
    // 0 / -5 is -0 before the normalization.
    expect(isPositiveZero(percentageChange(-5, -5, 'energyPercentageDifference'))).toBe(true);
  });

  it('returns null for a zero baseline without dividing (16.4)', () => {
    expect(percentageChange(10, 0, 'costPercentageDifference')).toBeNull();
    expect(percentageChange(0, 0, 'costPercentageDifference')).toBeNull();
    expect(percentageChange(10, -0, 'costPercentageDifference')).toBeNull();
  });

  it('returns percentageNotFinite when the quotient is not finite', () => {
    expect(percentageChange(1e308, 1e-308, 'costPercentageDifference')).toStrictEqual({
      kind: 'outOfRange',
      field: 'costPercentageDifference',
      limit: 'percentageNotFinite',
    });
    expect(percentageChange(-1e308, 1e-308, 'energyPercentageDifference')).toStrictEqual({
      kind: 'outOfRange',
      field: 'energyPercentageDifference',
      limit: 'percentageNotFinite',
    });
  });

  it('propagates the limit of an Out_Of_Range simulated value', () => {
    expect(
      percentageChange(outOfRange('maxEnergyKwh'), 100, 'energyPercentageDifference')
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'energyPercentageDifference',
      limit: 'maxEnergyKwh',
    });
  });

  it('propagates the limit of an Out_Of_Range baseline value', () => {
    expect(
      percentageChange(100, outOfRange('maxCostIdr'), 'costPercentageDifference')
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'costPercentageDifference',
      limit: 'maxCostIdr',
    });
  });

  // OD-03: simulated out-of-range, then baseline out-of-range, then zero baseline.
  it('reports the simulated Out_Of_Range value before the baseline one (OD-03)', () => {
    expect(
      percentageChange(
        outOfRange('maxEnergyKwh', { applianceId: 'sim' }),
        outOfRange('maxCostIdr', { applianceId: 'base' }),
        'costPercentageDifference'
      )
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'costPercentageDifference',
      limit: 'maxEnergyKwh',
    });
  });

  it('reports an Out_Of_Range simulated value before a zero baseline (OD-03)', () => {
    expect(percentageChange(outOfRange('maxCostIdr'), 0, 'costPercentageDifference')).toStrictEqual(
      {
        kind: 'outOfRange',
        field: 'costPercentageDifference',
        limit: 'maxCostIdr',
      }
    );
  });

  it('reports an Out_Of_Range baseline before the zero-baseline null (OD-03)', () => {
    expect(
      percentageChange(0, outOfRange('maxEnergyKwh'), 'energyPercentageDifference')
    ).toStrictEqual({
      kind: 'outOfRange',
      field: 'energyPercentageDifference',
      limit: 'maxEnergyKwh',
    });
  });

  it('returns null for numbers with a zero baseline after both Out_Of_Range checks pass (OD-03)', () => {
    expect(percentageChange(7, 0, 'energyPercentageDifference')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Property 9
// ---------------------------------------------------------------------------------------------

/** Values around both limits, zeros, non-finite values and arbitrary doubles. */
const arbDouble: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.double() },
  { weight: 2, arbitrary: fc.double({ min: -2e12, max: 2e12, noNaN: true }) },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      0,
      -0,
      MAX_ENERGY_KWH,
      -MAX_ENERGY_KWH,
      MAX_ENERGY_KWH + 1,
      -MAX_ENERGY_KWH - 1,
      MAX_COST_IDR,
      -MAX_COST_IDR,
      MAX_COST_IDR + 1,
      -MAX_COST_IDR - 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY
    ),
  }
);

const arbOutOfRange: fc.Arbitrary<OutOfRangeResult> = fc.record(
  {
    kind: fc.constant<'outOfRange'>('outOfRange'),
    limit: fc.constantFrom(...LIMITS),
    field: fc.constantFrom(...FIELDS),
    applianceId: arbId,
    category: fc.constantFrom(...APPLIANCE_CATEGORIES),
  },
  { requiredKeys: ['kind', 'limit', 'field'] }
);

/** A number within ±2e9 or an Out_Of_Range_Result. */
const arbGuarded: fc.Arbitrary<GuardedNumber> = fc.oneof(
  { weight: 3, arbitrary: fc.double({ min: -2e9, max: 2e9, noNaN: true }) },
  { weight: 1, arbitrary: arbOutOfRange }
);

/** Appliance with the upper-bound inputs of 37.8: 43,920,000 kWh at billing period 366. */
function upperBoundAppliance(index: number): Appliance {
  return {
    id: `bound-${index}`,
    name: `Bound ${index}`,
    category: 'Cooling',
    powerWatts: 50_000,
    hoursPerDay: 24,
    daysPerPeriod: 366,
    quantity: 100,
  };
}

function describeRun(input: unknown): string {
  return `input=${fc.stringify(input)}`;
}

describe('Property 9: Calculation limits guard and propagate', () => {
  // Feature: plugwise, Property 9: Calculation limits guard and propagate
  // **Validates: Requirements 39.2, 39.7, 10.7**
  it('returns a number iff the value is within its limit, and propagates Out_Of_Range_Results to every dependant', () => {
    // (a) A computed value is a number if and only if it is finite and within the limit.
    let guardRuns = 0;
    fc.assert(
      fc.property(arbDouble, fc.constantFrom(...FIELDS), fc.boolean(), (value, field, isEnergy) => {
        const context = describeRun({ value, field, isEnergy });
        const limitValue = isEnergy ? MAX_ENERGY_KWH : MAX_COST_IDR;
        const result = isEnergy ? guardEnergy(value, field) : guardCost(value, field);
        const isWithin = Number.isFinite(value) && Math.abs(value) <= limitValue;
        expect(typeof result === 'number', context).toBe(isWithin);
        if (typeof result === 'number') {
          expect(result === value, context).toBe(true);
          expect(Object.is(result, -0), context).toBe(false);
        } else {
          expect(result, context).toStrictEqual({
            kind: 'outOfRange',
            field,
            limit: isEnergy ? 'maxEnergyKwh' : 'maxCostIdr',
          });
        }
        guardRuns += 1;
      }),
      { numRuns: 100 }
    );
    expect(guardRuns).toBeGreaterThanOrEqual(MIN_RUNS);

    // (b) Sums, products and percentages depend on an Out_Of_Range operand exactly when one exists.
    let propagationRuns = 0;
    fc.assert(
      fc.property(
        fc.array(arbGuarded, { maxLength: 8 }),
        arbGuarded,
        arbGuarded,
        arbTariff,
        (terms, simulated, baseline, tariff) => {
          const context = describeRun({ terms, simulated, baseline, tariff });

          const firstOutOfRange = terms.find(isOutOfRange);
          const sum = sumGuarded(terms, 'totalEnergyKwh', guardEnergy);
          if (firstOutOfRange !== undefined) {
            expect(sum, context).toStrictEqual({
              kind: 'outOfRange',
              field: 'totalEnergyKwh',
              limit: firstOutOfRange.limit,
            });
          } else {
            const expected = terms.reduce<number>(
              (total, term) => total + (typeof term === 'number' ? term : 0),
              0
            );
            if (Math.abs(expected) <= MAX_ENERGY_KWH) {
              expect(typeof sum, context).toBe('number');
              if (typeof sum === 'number') expectValueClose(sum, expected);
            } else {
              expect(sum, context).toStrictEqual({
                kind: 'outOfRange',
                field: 'totalEnergyKwh',
                limit: 'maxEnergyKwh',
              });
            }
          }

          const cost = multiplyGuarded(simulated, tariff, 'applianceEstimatedCost');
          if (isOutOfRange(simulated)) {
            expect(isOutOfRange(cost) && cost.limit === simulated.limit, context).toBe(true);
            expect(isOutOfRange(cost) && cost.applianceId === simulated.applianceId, context).toBe(
              true
            );
          } else {
            const product = simulated * tariff;
            expect(typeof cost === 'number', context).toBe(Math.abs(product) <= MAX_COST_IDR);
          }

          const percentage = percentageChange(simulated, baseline, 'costPercentageDifference');
          if (isOutOfRange(simulated)) {
            expect(isOutOfRange(percentage) && percentage.limit === simulated.limit, context).toBe(
              true
            );
          } else if (isOutOfRange(baseline)) {
            expect(isOutOfRange(percentage) && percentage.limit === baseline.limit, context).toBe(
              true
            );
          } else if (baseline === 0) {
            expect(percentage, context).toBeNull();
          } else {
            // Operands within ±2e9 and a non-zero baseline of at least 5e-324 can still overflow.
            const quotient = ((simulated - baseline) / baseline) * 100;
            expect(typeof percentage === 'number', context).toBe(Number.isFinite(quotient));
          }
          propagationRuns += 1;
        }
      ),
      { numRuns: 100 }
    );
    expect(propagationRuns).toBeGreaterThanOrEqual(MIN_RUNS);

    // (c) Datasets built to exceed the limits: n Appliances of 43,920,000 kWh each.
    // Total energy is n × 43,920,000 exactly; its cost is that times the tariff.
    let datasetRuns = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.oneof(arbTariff, fc.constantFrom(0, 1500, MAX_TARIFF_PER_KWH)),
        (count, tariff) => {
          const context = describeRun({ count, tariff });
          const appliances = Array.from({ length: count }, (_, index) =>
            upperBoundAppliance(index)
          );
          const totalEnergy = count * MAX_APPLIANCE_ENERGY_KWH;
          const totalCost = totalEnergy * tariff;
          // Skip cases whose exact value is within 1e-9 of a limit; the comparison is not decisive there.
          fc.pre(Math.abs(totalCost - MAX_COST_IDR) > MAX_COST_IDR * 1e-9);

          // Per-Appliance energy never depends on the others: it stays a number.
          const single = calculateApplianceEnergy(upperBoundAppliance(0), 366);
          expect(single, context).toEqual({ ok: true, value: MAX_APPLIANCE_ENERGY_KWH });

          const energy = calculateTotalEnergy(appliances, 366);
          const cost = calculateTotalCost(appliances, {
            tariffPerKwh: tariff,
            currency: 'IDR',
            billingPeriodDays: 366,
            isExampleTariff: false,
          });
          expect(energy.ok && cost.ok, context).toBe(true);
          if (!energy.ok || !cost.ok) return;

          if (totalEnergy > MAX_ENERGY_KWH) {
            expect(energy.value, context).toStrictEqual({
              kind: 'outOfRange',
              field: 'totalEnergyKwh',
              limit: 'maxEnergyKwh',
            });
            // The cost depends on the Out_Of_Range energy: same root-cause limit.
            expect(cost.value, context).toStrictEqual({
              kind: 'outOfRange',
              field: 'totalEstimatedCost',
              limit: 'maxEnergyKwh',
            });
          } else {
            expect(energy.value, context).toBe(totalEnergy);
            if (totalCost > MAX_COST_IDR) {
              // Only the cost is out of range; the energy it was computed from stays a number.
              expect(cost.value, context).toStrictEqual({
                kind: 'outOfRange',
                field: 'totalEstimatedCost',
                limit: 'maxCostIdr',
              });
            } else {
              expect(typeof cost.value, context).toBe('number');
              if (typeof cost.value === 'number') expectValueClose(cost.value, totalCost);
            }
          }
          datasetRuns += 1;
        }
      ),
      { numRuns: 100 }
    );
    expect(datasetRuns).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});
