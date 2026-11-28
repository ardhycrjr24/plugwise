/**
 * Tests of the Energy_Calculator (Task 11.3, design §4.1–§4.4.1; requirements 9.1–9.7, 6.15, 4.5,
 * 39.2, 39.4, 39.7) and Properties 1–4.
 *
 * Covers `energyOf` (imported from its own module, it is not in the barrel),
 * `calculateApplianceEnergy` and `calculateTotalEnergy`, including OD-02 (duplicate and unknown
 * ids in `invalidAppliances`). The Requirement 29 reference values are in
 * `reference-cases.test.ts`; the Calculation_Limit cases of 37.8 and 37.11 are in `limits.test.ts`.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { calculateApplianceEnergy, calculateTotalEnergy } from '@/domain/calculations';
import { energyOf } from '@/domain/calculations/energy';
import type { Appliance } from '@/domain/models/appliance';
import type { CalcOutcome, GuardedNumber } from '@/domain/models/calculation';
import {
  MAX_APPLIANCE_ENERGY_KWH,
  MAX_APPLIANCES,
  MAX_ENERGY_KWH,
  MAX_QUANTITY,
  MIN_APPLIANCE_ENERGY_KWH,
} from '@/domain/models/limits';
import { validateAppliance } from '@/domain/validation';
import { arbAppliance, arbApplianceList, arbBillingPeriodDays } from '../../support/arbitraries';
import {
  exactAbs,
  exactApplianceEnergyKwh,
  exactCompare,
  exactFromNumber,
  exactSubtract,
  exactSum,
  type ExactDecimal,
} from '../../support/exact-decimal';
import { expectValueClose } from '../../support/tolerance';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

const UNKNOWN_ID = '(unknown)';

/** The number inside a successful outcome; fails the test for anything else. */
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

/** 50,000 W × 24 h × 366 days × 100 units (37.8); valid at billing period 366. */
const UPPER_BOUND: Appliance = appliance({
  id: 'upper',
  powerWatts: 50_000,
  hoursPerDay: 24,
  daysPerPeriod: 366,
  quantity: 100,
});

/** 0.1 W × 0.01 h × 1 day × 1 unit (6.15). */
const LOWER_BOUND: Appliance = appliance({
  id: 'lower',
  powerWatts: 0.1,
  hoursPerDay: 0.01,
  daysPerPeriod: 1,
  quantity: 1,
});

function exactToNumber(value: ExactDecimal): number {
  // The decimal text is converted by the engine with a single correct rounding.
  return Number(`${value.units}e-${value.scale}`);
}

function exactTotalEnergy(appliances: readonly Appliance[]): ExactDecimal {
  return exactSum(appliances.map((item) => exactApplianceEnergyKwh(item)));
}

/** True when the exact total is within 1 kWh (1e-9 × MAX_ENERGY_KWH) of the limit. */
function isNearEnergyLimit(total: ExactDecimal): boolean {
  const distance = exactAbs(exactSubtract(total, exactFromNumber(MAX_ENERGY_KWH)));
  return exactCompare(distance, exactFromNumber(1)) <= 0;
}

function isAboveEnergyLimit(total: ExactDecimal): boolean {
  return exactCompare(total, exactFromNumber(MAX_ENERGY_KWH)) > 0;
}

function describeRun(input: unknown): string {
  return `input=${fc.stringify(input)}`;
}

// ---------------------------------------------------------------------------------------------
// energyOf
// ---------------------------------------------------------------------------------------------

describe('energyOf', () => {
  it('applies (power × hours × days × quantity) / 1000', () => {
    expect(energyOf(appliance({ powerWatts: 500, hoursPerDay: 8, daysPerPeriod: 30 }))).toBe(120);
    expect(energyOf(appliance({ powerWatts: 2, hoursPerDay: 1, daysPerPeriod: 2 }))).toBe(0.004);
  });

  it('multiplies by the quantity', () => {
    expect(
      energyOf(appliance({ powerWatts: 1000, hoursPerDay: 1, daysPerPeriod: 1, quantity: 3 }))
    ).toBe(3);
  });

  it('returns the bound values of 6.15 and 37.8 without rounding', () => {
    expect(energyOf(UPPER_BOUND)).toBe(MAX_APPLIANCE_ENERGY_KWH);
    expect(energyOf(LOWER_BOUND)).toBe(MIN_APPLIANCE_ENERGY_KWH);
  });

  it('does not validate: its caller guarantees a valid Appliance', () => {
    expect(Number.isNaN(energyOf(appliance({ powerWatts: Number.NaN })))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// calculateApplianceEnergy
// ---------------------------------------------------------------------------------------------

describe('calculateApplianceEnergy', () => {
  it('returns the unrounded energy of a valid Appliance (9.1, 39.4)', () => {
    const outcome = calculateApplianceEnergy(appliance({ powerWatts: 65, hoursPerDay: 7.5 }), 30);
    expect(outcome).toEqual({ ok: true, value: (65 * 7.5 * 10 * 1) / 1000 });
  });

  it('accepts the upper-bound Appliance at billing period 366 (37.8)', () => {
    expect(calculateApplianceEnergy(UPPER_BOUND, 366)).toEqual({
      ok: true,
      value: 43_920_000,
    });
  });

  it('accepts the lower-bound Appliance (6.15)', () => {
    expect(calculateApplianceEnergy(LOWER_BOUND, 1)).toEqual({ ok: true, value: 0.000001 });
  });

  it('ignores the optional description', () => {
    const described = appliance({ description: 'Bedroom' });
    expect(calculateApplianceEnergy(described, 30)).toEqual(
      calculateApplianceEnergy(appliance(), 30)
    );
  });

  it('does not modify its input', () => {
    const frozen = Object.freeze(appliance());
    expect(() => calculateApplianceEnergy(frozen, 30)).not.toThrow();
    expect(frozen).toEqual(appliance());
  });

  it('rejects an Appliance whose daysPerPeriod exceeds the billing period (6.7)', () => {
    const candidate = appliance({ daysPerPeriod: 31 });
    const result = validateAppliance(candidate, { billingPeriodDays: 30 });
    expect(result.isValid).toBe(false);
    expect(calculateApplianceEnergy(candidate, 30)).toEqual({
      ok: false,
      error: { kind: 'invalidAppliances', applianceErrors: { 'a-1': result.errors } },
    });
    expect(Object.keys(result.errors)).toEqual(['daysPerPeriod']);
  });

  const invalidCandidates: readonly {
    readonly name: string;
    readonly candidate: unknown;
    readonly key: string;
    readonly fields: readonly string[];
  }[] = [
    {
      name: 'zero power',
      candidate: appliance({ id: 'zero', powerWatts: 0 }),
      key: 'zero',
      fields: ['powerWatts'],
    },
    {
      name: 'a numeric string for the hours',
      candidate: { ...appliance({ id: 'text' }), hoursPerDay: '2' },
      key: 'text',
      fields: ['hoursPerDay'],
    },
    {
      name: 'several invalid fields',
      candidate: appliance({ id: 'many', name: '', quantity: 101, powerWatts: Number.NaN }),
      key: 'many',
      fields: ['name', 'powerWatts', 'quantity'],
    },
    {
      name: 'a non-string id',
      candidate: { ...appliance(), id: 42 },
      key: UNKNOWN_ID,
      fields: ['id'],
    },
    { name: 'null', candidate: null, key: UNKNOWN_ID, fields: [] },
    { name: 'undefined', candidate: undefined, key: UNKNOWN_ID, fields: [] },
    { name: 'a number', candidate: 7, key: UNKNOWN_ID, fields: [] },
    { name: 'an array', candidate: [appliance()], key: UNKNOWN_ID, fields: [] },
    { name: 'an empty object', candidate: {}, key: UNKNOWN_ID, fields: [] },
  ];

  it.each(invalidCandidates)(
    'returns invalidAppliances with exactly the Validator errors for $name (9.6)',
    ({ candidate, key, fields }) => {
      const validation = validateAppliance(candidate, { billingPeriodDays: 30 });
      expect(validation.isValid).toBe(false);
      const outcome = calculateApplianceEnergy(candidate, 30);
      expect(outcome).toEqual({
        ok: false,
        error: { kind: 'invalidAppliances', applianceErrors: { [key]: validation.errors } },
      });
      if (!outcome.ok && outcome.error.kind === 'invalidAppliances') {
        expect(Object.keys(outcome.error.applianceErrors)).toEqual([key]);
        const errorFields = Object.keys(outcome.error.applianceErrors[key] ?? {});
        for (const field of fields) {
          expect(errorFields).toContain(field);
        }
      }
    }
  );

  it('never throws for any input type (9.6)', () => {
    const inputs: readonly unknown[] = [
      null,
      undefined,
      0,
      '',
      'x',
      true,
      [],
      {},
      () => 1,
      Symbol('s'),
    ];
    for (const input of inputs) {
      expect(() => calculateApplianceEnergy(input, 30)).not.toThrow();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// calculateTotalEnergy
// ---------------------------------------------------------------------------------------------

describe('calculateTotalEnergy', () => {
  it('returns 0 for an empty list (9.3)', () => {
    expect(calculateTotalEnergy([], 30)).toEqual({ ok: true, value: 0 });
  });

  it('sums the energy of every entry (9.2)', () => {
    const list = [
      appliance({ id: 'a', powerWatts: 500, hoursPerDay: 8, daysPerPeriod: 30 }),
      appliance({ id: 'b', powerWatts: 65, hoursPerDay: 8, daysPerPeriod: 30 }),
      appliance({ id: 'c', powerWatts: 10, hoursPerDay: 10, daysPerPeriod: 30 }),
    ];
    expect(calculateTotalEnergy(list, 30)).toEqual({ ok: true, value: 138.6 });
  });

  it('does not modify its input list', () => {
    const list = Object.freeze([
      Object.freeze(appliance({ id: 'a' })),
      Object.freeze(appliance({ id: 'b' })),
    ]);
    expect(numberOf(calculateTotalEnergy(list, 30))).toBe(4);
    expect(list).toEqual([appliance({ id: 'a' }), appliance({ id: 'b' })]);
  });

  it('sums 200 upper-bound Appliances to an Out_Of_Range_Result (39.2, OD-06)', () => {
    const list = Array.from({ length: 200 }, (_, index) => ({
      ...UPPER_BOUND,
      id: `upper-${index}`,
    }));
    expect(calculateTotalEnergy(list, 366)).toEqual({
      ok: true,
      value: { kind: 'outOfRange', field: 'totalEnergyKwh', limit: 'maxEnergyKwh' },
    });
  });

  it('keeps a total below the limit as a number', () => {
    const list = Array.from({ length: 22 }, (_, index) => ({
      ...UPPER_BOUND,
      id: `upper-${index}`,
    }));
    expect(calculateTotalEnergy(list, 366)).toEqual({ ok: true, value: 22 * 43_920_000 });
  });

  it('turns a total just above the limit into an Out_Of_Range_Result', () => {
    const list = Array.from({ length: 23 }, (_, index) => ({
      ...UPPER_BOUND,
      id: `upper-${index}`,
    }));
    const outcome = calculateTotalEnergy(list, 366);
    expect(outcome).toEqual({
      ok: true,
      value: { kind: 'outOfRange', field: 'totalEnergyKwh', limit: 'maxEnergyKwh' },
    });
  });

  it('returns invalidAppliances for every rejected id and no number (9.7)', () => {
    const list: readonly unknown[] = [
      appliance({ id: 'ok-1' }),
      appliance({ id: 'bad-1', powerWatts: 0 }),
      appliance({ id: 'ok-2' }),
      appliance({ id: 'bad-2', quantity: 0 }),
    ];
    const outcome = calculateTotalEnergy(list, 30);
    expect(outcome).toEqual({
      ok: false,
      error: {
        kind: 'invalidAppliances',
        applianceErrors: {
          'bad-1': validateAppliance(list[1], { billingPeriodDays: 30 }).errors,
          'bad-2': validateAppliance(list[3], { billingPeriodDays: 30 }).errors,
        },
      },
    });
  });

  it('returns invalidAppliances, not an Out_Of_Range_Result, when a rejected entry accompanies out-of-range data', () => {
    const list: readonly unknown[] = [
      ...Array.from({ length: 30 }, (_, index) => ({ ...UPPER_BOUND, id: `upper-${index}` })),
      appliance({ id: 'bad', powerWatts: -1 }),
    ];
    const outcome = calculateTotalEnergy(list, 366);
    expect(outcome.ok).toBe(false);
    expect(outcome).not.toHaveProperty('value');
  });

  // OD-02: calculators assume validated data. Duplicate-id integrity of the data set is enforced by
  // Task 14.1; here only the `invalidAppliances` keys are pinned.
  describe('OD-02: duplicate and unknown ids', () => {
    it('keeps the errors of the FIRST rejected entry when ids repeat', () => {
      const first = appliance({ id: 'dup', powerWatts: 0 });
      const second = appliance({ id: 'dup', name: '', quantity: 101 });
      const firstErrors = validateAppliance(first, { billingPeriodDays: 30 }).errors;
      const secondErrors = validateAppliance(second, { billingPeriodDays: 30 }).errors;
      expect(Object.keys(firstErrors)).toEqual(['powerWatts']);
      expect(Object.keys(secondErrors)).not.toEqual(['powerWatts']);

      expect(calculateTotalEnergy([first, second], 30)).toEqual({
        ok: false,
        error: { kind: 'invalidAppliances', applianceErrors: { dup: firstErrors } },
      });
      // Reversed order: now the other entry is the first.
      expect(calculateTotalEnergy([second, first], 30)).toEqual({
        ok: false,
        error: { kind: 'invalidAppliances', applianceErrors: { dup: secondErrors } },
      });
    });

    it('lets a rejected entry win over a valid entry with the same id', () => {
      const bad = appliance({ id: 'same', powerWatts: 0 });
      const outcome = calculateTotalEnergy([appliance({ id: 'same' }), bad], 30);
      expect(outcome).toEqual({
        ok: false,
        error: {
          kind: 'invalidAppliances',
          applianceErrors: { same: validateAppliance(bad, { billingPeriodDays: 30 }).errors },
        },
      });
    });

    it("collapses every rejected entry with a non-string id into the single key '(unknown)'", () => {
      const list: readonly unknown[] = [
        { ...appliance(), id: 1 },
        null,
        'text',
        { ...appliance(), id: undefined },
        appliance({ id: 'named', powerWatts: 0 }),
        { ...appliance(), id: 2, powerWatts: 0 },
      ];
      const outcome = calculateTotalEnergy(list, 30);
      const firstErrors = validateAppliance(list[0], { billingPeriodDays: 30 }).errors;
      expect(outcome).toEqual({
        ok: false,
        error: {
          kind: 'invalidAppliances',
          applianceErrors: {
            [UNKNOWN_ID]: firstErrors,
            named: validateAppliance(list[4], { billingPeriodDays: 30 }).errors,
          },
        },
      });
    });

    it('never returns a partial sum when an entry is rejected', () => {
      const outcome = calculateTotalEnergy([appliance({ id: 'a' }), null], 30);
      expect(outcome.ok).toBe(false);
      expect(outcome).not.toHaveProperty('value');
    });

    it('counts two VALID Appliances that share an id as two entries (OD-02)', () => {
      // OD-02: the calculator assumes unique ids. Id-uniqueness integrity is enforced by dataset
      // validation (Task 14.1 `validateSnapshot`, import 23.6), not by the calculation engine.
      const large = appliance({
        id: 'twin',
        powerWatts: 500,
        hoursPerDay: 8,
        daysPerPeriod: 30,
        quantity: 1,
      });
      const small = appliance({
        id: 'twin',
        powerWatts: 65,
        hoursPerDay: 8,
        daysPerPeriod: 30,
        quantity: 1,
      });
      const largeEnergy = numberOf(calculateApplianceEnergy(large, 30));
      const smallEnergy = numberOf(calculateApplianceEnergy(small, 30));
      const outcome = calculateTotalEnergy([large, small], 30);
      expect(outcome.ok).toBe(true);
      const total = numberOf(outcome);
      expectValueClose(total, largeEnergy + smallEnergy);
      expectValueClose(total, 135.6);
      expect(total).not.toBe(largeEnergy);
      expect(total).not.toBe(smallEnergy);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Properties 1–4
// ---------------------------------------------------------------------------------------------

/** A billing period together with one valid Appliance; the bound Appliances are always reachable. */
const arbBillingAndAppliance: fc.Arbitrary<readonly [number, Appliance]> = fc.oneof(
  {
    weight: 1,
    arbitrary: fc.constantFrom<readonly [number, Appliance]>([366, UPPER_BOUND], [1, LOWER_BOUND]),
  },
  {
    weight: 9,
    arbitrary: arbBillingPeriodDays.chain((days) =>
      fc.tuple(fc.constant(days), arbAppliance(days))
    ),
  }
);

/** The Out_Of_Range_Result of a total energy above `MAX_ENERGY_KWH` (39.2). */
const OUT_OF_RANGE_TOTAL = {
  kind: 'outOfRange',
  field: 'totalEnergyKwh',
  limit: 'maxEnergyKwh',
} as const;

/** A billing period, a list of 0–199 valid Appliances, and one more valid Appliance with a new id. */
const arbBillingListAndExtra: fc.Arbitrary<readonly [number, Appliance[], Appliance]> =
  arbBillingPeriodDays.chain((days) =>
    fc
      .tuple(fc.constant(days), arbApplianceList(days, 0, MAX_APPLIANCES - 1), arbAppliance(days))
      .filter(([, list, extra]) => !list.some((item) => item.id === extra.id))
  );

/** A billing period, a list of 0–200 valid Appliances, and a permutation of that list. */
const arbBillingListAndPermutation: fc.Arbitrary<readonly [number, Appliance[], Appliance[]]> =
  arbBillingPeriodDays.chain((days) =>
    arbApplianceList(days).chain((list) =>
      fc.tuple(
        fc.constant(days),
        fc.constant(list),
        fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length })
      )
    )
  );

/** A valid Appliance and an integer factor k from 1 to floor(100 / quantity) (Property 3). */
const arbBillingApplianceAndFactor: fc.Arbitrary<readonly [number, Appliance, number]> =
  arbBillingPeriodDays.chain((days) =>
    arbAppliance(days).chain((valid) =>
      fc.tuple(
        fc.constant(days),
        fc.constant(valid),
        fc.integer({ min: 1, max: Math.floor(MAX_QUANTITY / valid.quantity) })
      )
    )
  );

describe('Property 1: Appliance energy follows the formula and stays within bounds', () => {
  // Feature: plugwise, Property 1: Appliance energy follows the formula and stays within bounds
  // **Validates: Requirements 6.15, 9.1, 39.4**
  it('returns (power × hours × days × quantity) / 1000, finite, within 0.000001 and 43,920,000 kWh, unrounded', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbBillingAndAppliance, ([billingPeriodDays, valid]) => {
        const context = describeRun({ billingPeriodDays, valid });
        const energy = numberOf(calculateApplianceEnergy(valid, billingPeriodDays));
        const formula =
          (valid.powerWatts * valid.hoursPerDay * valid.daysPerPeriod * valid.quantity) / 1000;
        expectValueClose(energy, formula);
        // The exact decimal value rules out any rounding applied by the calculator (39.4).
        expectValueClose(energy, exactToNumber(exactApplianceEnergyKwh(valid)));
        expect(Number.isFinite(energy), context).toBe(true);
        expect(energy, context).toBeGreaterThanOrEqual(MIN_APPLIANCE_ENERGY_KWH);
        expect(energy, context).toBeLessThanOrEqual(MAX_APPLIANCE_ENERGY_KWH);
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

describe('Property 2: Total energy is the sum of its entries', () => {
  // Feature: plugwise, Property 2: Total energy is the sum of its entries
  // **Validates: Requirements 9.2, 9.3, 4.5**
  it('equals the sum of calculateApplianceEnergy over the list, and adding one Appliance adds its energy', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbBillingListAndExtra, ([billingPeriodDays, list, extra]) => {
        const context = describeRun({ billingPeriodDays, list, extra });
        const exact = exactTotalEnergy(list);
        const exactWithExtra = exactTotalEnergy([...list, extra]);
        fc.pre(!isNearEnergyLimit(exact) && !isNearEnergyLimit(exactWithExtra));

        const total = calculateTotalEnergy(list, billingPeriodDays);
        if (isAboveEnergyLimit(exact)) {
          // Above the limit the total is an Out_Of_Range_Result, never a partial sum (OD-06).
          expect(total, context).toEqual({ ok: true, value: OUT_OF_RANGE_TOTAL });
        } else {
          const entries = list.map((item) =>
            numberOf(calculateApplianceEnergy(item, billingPeriodDays))
          );
          const sum = entries.reduce((subtotal, entry) => subtotal + entry, 0);
          expectValueClose(numberOf(total), sum);
          expectValueClose(numberOf(total), exactToNumber(exact));

          // Adding one valid Appliance increases the total by exactly its energy, within tolerance.
          const withExtra = calculateTotalEnergy([...list, extra], billingPeriodDays);
          if (isAboveEnergyLimit(exactWithExtra)) {
            expect(withExtra, context).toEqual({ ok: true, value: OUT_OF_RANGE_TOTAL });
          } else {
            const extraEnergy = numberOf(calculateApplianceEnergy(extra, billingPeriodDays));
            expectValueClose(numberOf(withExtra), numberOf(total) + extraEnergy);
          }
        }
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

describe('Property 3: Energy is linear in quantity', () => {
  // Feature: plugwise, Property 3: Energy is linear in quantity
  // **Validates: Requirements 9.4**
  it('gives k times the energy when the quantity is multiplied by k', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbBillingApplianceAndFactor, ([billingPeriodDays, valid, factor]) => {
        const context = describeRun({ billingPeriodDays, valid, factor });
        const single = numberOf(calculateApplianceEnergy(valid, billingPeriodDays));
        const scaled = numberOf(
          calculateApplianceEnergy(
            { ...valid, quantity: valid.quantity * factor },
            billingPeriodDays
          )
        );
        expect(valid.quantity * factor, context).toBeLessThanOrEqual(MAX_QUANTITY);
        expectValueClose(scaled, factor * single);
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

describe('Property 4: Total energy is order-independent', () => {
  // Feature: plugwise, Property 4: Total energy is order-independent
  // **Validates: Requirements 9.5**
  it('returns equal totals for any permutation of the list', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbBillingListAndPermutation, ([billingPeriodDays, list, permuted]) => {
        const context = describeRun({ billingPeriodDays, list, permuted });
        const exact = exactTotalEnergy(list);
        fc.pre(!isNearEnergyLimit(exact));
        const original = calculateTotalEnergy(list, billingPeriodDays);
        const reordered = calculateTotalEnergy(permuted, billingPeriodDays);
        if (isAboveEnergyLimit(exact)) {
          expect(original, context).toEqual({ ok: true, value: OUT_OF_RANGE_TOTAL });
          expect(reordered, context).toEqual({ ok: true, value: OUT_OF_RANGE_TOTAL });
        } else {
          expectValueClose(numberOf(reordered), numberOf(original));
        }
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});
