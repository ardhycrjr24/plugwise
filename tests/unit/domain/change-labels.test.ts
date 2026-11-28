/**
 * Change label and difference direction tests (Task 12.4; requirements 12.4, 12.6, 16.8, 18.4,
 * 11.9, D-23; design §4.6.1, §5.5).
 *
 * Property 32 is the only property in this file. The displayed direction is derived here without
 * `change-labels.ts`: from the exact-decimal oracle (`roundHalfExpand`) and from the text of the
 * Formatter, never from a sign probe.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  changeLabel,
  classifyDifference,
  type ChangeLabel,
  type DifferenceDirection,
  type DifferenceKind,
} from '@/domain/formatting/change-labels';
import {
  COST_FORMAT_OPTIONS,
  ENERGY_FORMAT_OPTIONS,
  FORMAT_LOCALE,
  formatCost,
  formatEnergy,
} from '@/domain/formatting/format';
import type {
  CalculationLimit,
  GuardedNumber,
  OutOfRangeResult,
  ResultField,
} from '@/domain/models/calculation';

import {
  DISPLAY_FRACTION_DIGITS,
  exactFromNumber,
  roundHalfExpand,
} from '../../support/exact-decimal';

/** Minimum number of generated cases Property 32 must have executed. */
const MIN_RUNS = 100;

const KINDS = ['energy', 'cost'] as const satisfies readonly DifferenceKind[];
const LIMITS = [
  'maxEnergyKwh',
  'maxCostIdr',
  'percentageNotFinite',
] as const satisfies readonly CalculationLimit[];
const FIELDS = [
  'applianceEnergyKwh',
  'applianceEstimatedCost',
  'categoryEnergyKwh',
  'categorySharePercent',
  'costSharePercent',
  'totalEnergyKwh',
  'totalEstimatedCost',
  'energyDifferenceKwh',
  'energySavedKwh',
  'costDifference',
  'costSaved',
  'energyPercentageDifference',
] as const satisfies readonly ResultField[];

/** Text the Formatter prints for a value that displays as zero (11.9). */
const ZERO_TEXT = { energy: '0,00 kWh', cost: 'Rp0' } as const;

type Sign = -1 | 0 | 1;

/**
 * Feeds input of the wrong type to the typed functions. This is the single cast in the file: the
 * functions must be total for non-number input (design §4.6.1 table), which the types forbid.
 */
function asGuardedNumber(input: unknown): GuardedNumber {
  return input as GuardedNumber;
}

/** Sign of the value rounded half away from zero at the kind's Display_Precision (11.8, 11.9). */
function expectedSign(value: number, kind: DifferenceKind): Sign {
  const units = roundHalfExpand(exactFromNumber(value), DISPLAY_FRACTION_DIGITS[kind]);
  if (units < 0n) return -1;
  return units > 0n ? 1 : 0;
}

const DIRECTION_BY_SIGN: Readonly<Record<Sign, DifferenceDirection>> = {
  [-1]: 'decrease',
  [0]: 'noVisibleChange',
  [1]: 'increase',
};
const LABEL_BY_SIGN: Readonly<Record<Sign, ChangeLabel>> = {
  [-1]: 'estimatedIncrease',
  [0]: 'noVisibleChange',
  [1]: 'estimatedSavings',
};
/** 16.11: saved = −difference, so a decrease is a saving (design §4.6.1). */
const LABEL_BY_DIRECTION: Readonly<Record<DifferenceDirection, ChangeLabel>> = {
  decrease: 'estimatedSavings',
  increase: 'estimatedIncrease',
  noVisibleChange: 'noVisibleChange',
  unknown: 'unknown',
};

function formatterText(value: number, kind: DifferenceKind): string {
  const result = kind === 'energy' ? formatEnergy(value) : formatCost(value);
  if (result.kind !== 'text') throw new Error(`Formatter returned ${result.kind} for ${value}`);
  return result.text;
}

function outOfRange(
  limit: CalculationLimit,
  field: ResultField,
  applianceId?: string
): OutOfRangeResult {
  return applianceId === undefined
    ? { kind: 'outOfRange', limit, field }
    : { kind: 'outOfRange', limit, field, applianceId };
}

/** JSON.stringify that survives bigint, NaN, ±Infinity, undefined and -0. */
function describeCase(input: unknown): string {
  return JSON.stringify(input, (_key, value: unknown) => {
    if (typeof value === 'bigint') return `${value}n`;
    if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
      return Object.is(value, -0) ? '-0' : String(value);
    }
    if (value === undefined) return 'undefined';
    return value;
  });
}

// ---------------------------------------------------------------------------------------------
// Generators for Property 32
// ---------------------------------------------------------------------------------------------

/** Half of the last displayed digit per kind: the rounding boundary of 11.8. */
const HALF_UNIT = { energy: 0.005, cost: 0.5 } as const;

const arbKind: fc.Arbitrary<DifferenceKind> = fc.constantFrom(...KINDS);
const arbSign: fc.Arbitrary<-1 | 1> = fc.constantFrom(-1, 1);

interface FiniteCase {
  readonly tag: 'finite';
  readonly kind: DifferenceKind;
  readonly value: number;
}
interface OutOfRangeCase {
  readonly tag: 'outOfRange';
  readonly kind: DifferenceKind;
  readonly result: OutOfRangeResult;
}
interface InvalidCase {
  readonly tag: 'invalid';
  readonly kind: DifferenceKind;
  readonly input: unknown;
}
type PropertyCase = FiniteCase | OutOfRangeCase | InvalidCase;

const BOUNDARY_VALUES: readonly number[] = [
  0,
  -0,
  Number.MIN_VALUE,
  -Number.MIN_VALUE,
  1e-9,
  -1e-9,
  0.004,
  -0.004,
  0.005,
  -0.005,
  0.0049999,
  -0.0049999,
  0.015,
  -0.015,
  0.4,
  -0.4,
  0.5,
  -0.5,
  0.49999,
  -0.49999,
  1,
  -1,
  1.5,
  -1.5,
  1e9,
  -1e9,
  1e12,
  -1e12,
  Number.MAX_VALUE,
  -Number.MAX_VALUE,
];

const finiteSlot = (arbValue: fc.Arbitrary<[DifferenceKind, number]>) =>
  arbValue.map(([kind, value]): FiniteCase => ({ tag: 'finite', kind, value }));

const arbFiniteCase: fc.Arbitrary<FiniteCase> = fc.oneof(
  // Fixed boundary and extreme values, for either kind.
  { weight: 2, arbitrary: finiteSlot(fc.tuple(arbKind, fc.constantFrom(...BOUNDARY_VALUES))) },
  // Strictly inside the half unit: always displays as zero, of either sign.
  {
    weight: 2,
    arbitrary: finiteSlot(
      fc
        .tuple(arbKind, arbSign, fc.double({ min: 0, max: 0.99, noNaN: true }))
        .map(([kind, sign, fraction]): [DifferenceKind, number] => [
          kind,
          sign * HALF_UNIT[kind] * fraction,
        ])
    ),
  },
  // At or beyond the half unit, up to a few units.
  {
    weight: 2,
    arbitrary: finiteSlot(
      fc
        .tuple(arbKind, arbSign, fc.double({ min: 1, max: 3, noNaN: true }))
        .map(([kind, sign, factor]): [DifferenceKind, number] => [
          kind,
          sign * HALF_UNIT[kind] * factor,
        ])
    ),
  },
  // Exact halves and units: multiples of 0.005 (energy ties) and of 0.5 (cost ties).
  {
    weight: 2,
    arbitrary: finiteSlot(
      fc
        .tuple(arbKind, fc.integer({ min: -2_000_000, max: 2_000_000 }))
        .map(([kind, steps]): [DifferenceKind, number] => [
          kind,
          kind === 'energy' ? steps / 200 : steps / 2,
        ])
    ),
  },
  // Just below and just above a tie.
  {
    weight: 1,
    arbitrary: finiteSlot(
      fc
        .tuple(
          arbKind,
          fc.integer({ min: -2_000, max: 2_000 }),
          arbSign,
          fc.constantFrom(1e-12, 1e-9, 1e-6, 1e-4)
        )
        .map(([kind, steps, sign, tiny]): [DifferenceKind, number] => [
          kind,
          (kind === 'energy' ? steps / 200 : steps / 2) + sign * tiny,
        ])
    ),
  },
  // Magnitude spread from 1e-9 up to 1e12.
  {
    weight: 2,
    arbitrary: finiteSlot(
      fc
        .tuple(
          arbKind,
          fc.integer({ min: -1_000_000, max: 1_000_000 }),
          fc.integer({ min: -9, max: 6 })
        )
        .map(([kind, mantissa, exponent]): [DifferenceKind, number] => [
          kind,
          mantissa * 10 ** exponent,
        ])
    ),
  },
  // Any finite double.
  {
    weight: 1,
    arbitrary: finiteSlot(fc.tuple(arbKind, fc.double({ noNaN: true, noDefaultInfinity: true }))),
  }
);

const arbOutOfRangeCase: fc.Arbitrary<OutOfRangeCase> = fc
  .tuple(
    arbKind,
    fc.constantFrom(...LIMITS),
    fc.constantFrom(...FIELDS),
    fc.option(fc.constantFrom('a-1', 'b-2'), { nil: undefined })
  )
  .map(([kind, limit, field, applianceId]) => ({
    tag: 'outOfRange',
    kind,
    result: outOfRange(limit, field, applianceId),
  }));

const arbInvalidCase: fc.Arbitrary<InvalidCase> = fc
  .tuple(
    arbKind,
    fc.oneof(
      fc.constantFrom<unknown>(
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        null,
        undefined,
        true,
        10n,
        '',
        '1',
        'abc'
      ),
      fc.string(),
      fc.bigInt()
    )
  )
  .map(([kind, input]) => ({ tag: 'invalid', kind, input }));

const arbPropertyCase: fc.Arbitrary<PropertyCase> = fc.oneof(
  { weight: 10, arbitrary: arbFiniteCase },
  { weight: 2, arbitrary: arbOutOfRangeCase },
  { weight: 2, arbitrary: arbInvalidCase }
);

// ---------------------------------------------------------------------------------------------
// Property 32
// ---------------------------------------------------------------------------------------------

describe('Property 32: Change labels and directions follow the displayed value', () => {
  // Feature: plugwise, Property 32: Change labels and directions follow the displayed value
  // **Validates: Requirements 12.4, 12.6, 16.8, 18.4, 11.9**
  it('direction and label follow the sign the Formatter displays, per kind', () => {
    const outcomes = new Map<string, number>();
    const count = (key: string): void => {
      outcomes.set(key, (outcomes.get(key) ?? 0) + 1);
    };
    let runs = 0;

    fc.assert(
      fc.property(arbPropertyCase, (testCase) => {
        runs += 1;
        const context = describeCase(testCase);
        const { kind } = testCase;

        if (testCase.tag !== 'finite') {
          const input = testCase.tag === 'outOfRange' ? testCase.result : testCase.input;
          const before = describeCase(input);
          const guarded = asGuardedNumber(input);
          expect(classifyDifference(guarded, kind), context).toBe('unknown');
          expect(changeLabel(guarded, kind), context).toBe('unknown');
          expect(describeCase(input), `input changed: ${context}`).toBe(before);
          count(`${testCase.tag}:unknown`);
          return;
        }

        const { value } = testCase;
        const sign = expectedSign(value, kind);
        const text = formatterText(value, kind);
        // The Formatter's own output agrees with the oracle: minus exactly when it shows a minus
        // sign, zero text exactly when the rounded value is zero (it prints no "+").
        expect(text.startsWith('-'), `formatter minus ${context}: ${text}`).toBe(sign < 0);
        expect(text === ZERO_TEXT[kind], `formatter zero ${context}: ${text}`).toBe(sign === 0);

        const direction = classifyDifference(value, kind);
        expect(direction, `direction ${context}: ${text}`).toBe(DIRECTION_BY_SIGN[sign]);
        expect(changeLabel(value, kind), `label of saved ${context}: ${text}`).toBe(
          LABEL_BY_SIGN[sign]
        );

        // saved = −difference exactly (16.11): decrease ↔ savings, increase ↔ increase.
        const negated = -value;
        expect(changeLabel(negated, kind), `saved = -d ${context}: ${text}`).toBe(
          LABEL_BY_DIRECTION[direction]
        );
        expect(Number.isFinite(negated) && Object.is(-negated, value), context).toBe(true);

        count(`${kind}:${direction}`);
        count(`direction:${direction}`);
        count(`label:${changeLabel(negated, kind)}`);
      }),
      { numRuns: 100 }
    );

    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    for (const kind of KINDS) {
      for (const direction of ['decrease', 'increase', 'noVisibleChange'] as const) {
        expect(
          outcomes.get(`${kind}:${direction}`) ?? 0,
          `${kind}:${direction}`
        ).toBeGreaterThanOrEqual(1);
      }
    }
    for (const label of ['estimatedSavings', 'estimatedIncrease', 'noVisibleChange'] as const) {
      expect(outcomes.get(`label:${label}`) ?? 0, label).toBeGreaterThanOrEqual(1);
    }
    expect(outcomes.get('outOfRange:unknown') ?? 0).toBeGreaterThanOrEqual(1);
    expect(outcomes.get('invalid:unknown') ?? 0).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Examples (requirements 12.6, 16.8, 11.9; design §4.6.1)
// ---------------------------------------------------------------------------------------------

type DirectionRow = readonly [DifferenceKind, number, DifferenceDirection];
type LabelRow = readonly [DifferenceKind, number, ChangeLabel];

const DIRECTION_ROWS: readonly DirectionRow[] = [
  // 12.6 examples
  ['energy', -0.004, 'noVisibleChange'],
  ['energy', -0.005, 'decrease'],
  ['cost', -0.4, 'noVisibleChange'],
  ['cost', -0.5, 'decrease'],
  // Exact zero and negative zero
  ['energy', 0, 'noVisibleChange'],
  ['energy', -0, 'noVisibleChange'],
  ['cost', 0, 'noVisibleChange'],
  ['cost', -0, 'noVisibleChange'],
  // Increase and decrease
  ['energy', 0.01, 'increase'],
  ['energy', -0.01, 'decrease'],
  ['cost', 1, 'increase'],
  ['cost', -1, 'decrease'],
  // Ties and neighbours on both sides (half away from zero)
  ['energy', 0.005, 'increase'],
  ['energy', 0.004, 'noVisibleChange'],
  ['energy', 0.0049999, 'noVisibleChange'],
  ['energy', -0.0049999, 'noVisibleChange'],
  ['energy', 0.015, 'increase'],
  ['cost', 0.5, 'increase'],
  ['cost', 0.4, 'noVisibleChange'],
  ['cost', 0.49999, 'noVisibleChange'],
  ['cost', 1.5, 'increase'],
  ['cost', -1.5, 'decrease'],
  // Energy and cost are decided independently
  ['cost', 0.4, 'noVisibleChange'],
  ['energy', 0.4, 'increase'],
  ['cost', -0.4, 'noVisibleChange'],
  ['energy', -0.4, 'decrease'],
  ['energy', -0.004, 'noVisibleChange'],
  // Large magnitudes
  ['energy', 1e9, 'increase'],
  ['energy', -1e9, 'decrease'],
  ['cost', 1e12, 'increase'],
  ['cost', -1e12, 'decrease'],
  // Extreme finite numbers
  ['energy', Number.MIN_VALUE, 'noVisibleChange'],
  ['energy', -Number.MIN_VALUE, 'noVisibleChange'],
  ['cost', Number.MIN_VALUE, 'noVisibleChange'],
  ['cost', -Number.MIN_VALUE, 'noVisibleChange'],
  ['energy', Number.MAX_VALUE, 'increase'],
  ['energy', -Number.MAX_VALUE, 'decrease'],
  ['cost', Number.MAX_VALUE, 'increase'],
  ['cost', -Number.MAX_VALUE, 'decrease'],
];

const LABEL_ROWS: readonly LabelRow[] = [
  // 12.6 examples: saved = −difference
  ['energy', 0.005, 'estimatedSavings'],
  ['energy', 0.004, 'noVisibleChange'],
  ['cost', 0.5, 'estimatedSavings'],
  ['cost', 0.4, 'noVisibleChange'],
  ['energy', 0, 'noVisibleChange'],
  ['energy', -0, 'noVisibleChange'],
  ['cost', 0, 'noVisibleChange'],
  ['cost', -0, 'noVisibleChange'],
  ['energy', -0.01, 'estimatedIncrease'],
  ['energy', 0.01, 'estimatedSavings'],
  ['cost', -1, 'estimatedIncrease'],
  ['cost', 1, 'estimatedSavings'],
  ['energy', -0.005, 'estimatedIncrease'],
  ['energy', -0.004, 'noVisibleChange'],
  ['cost', -0.5, 'estimatedIncrease'],
  ['cost', -0.4, 'noVisibleChange'],
  ['cost', 1.5, 'estimatedSavings'],
  ['cost', -1.5, 'estimatedIncrease'],
  ['energy', 0.4, 'estimatedSavings'],
  ['cost', 0.4, 'noVisibleChange'],
  ['energy', -0.4, 'estimatedIncrease'],
  ['energy', 1e9, 'estimatedSavings'],
  ['energy', -1e9, 'estimatedIncrease'],
  ['cost', 1e12, 'estimatedSavings'],
  ['cost', -1e12, 'estimatedIncrease'],
  ['energy', Number.MIN_VALUE, 'noVisibleChange'],
  ['energy', -Number.MIN_VALUE, 'noVisibleChange'],
  ['cost', Number.MIN_VALUE, 'noVisibleChange'],
  ['cost', -Number.MIN_VALUE, 'noVisibleChange'],
  ['energy', Number.MAX_VALUE, 'estimatedSavings'],
  ['cost', -Number.MAX_VALUE, 'estimatedIncrease'],
];

describe('classifyDifference examples', () => {
  it.each(DIRECTION_ROWS)('%s %s → %s', (kind, value, expected) => {
    expect(classifyDifference(value, kind)).toBe(expected);
  });

  it.each(DIRECTION_ROWS)('%s %s agrees with the Formatter zero text', (kind, value, expected) => {
    expect(formatterText(value, kind) === ZERO_TEXT[kind]).toBe(expected === 'noVisibleChange');
  });
});

describe('changeLabel examples', () => {
  it.each(LABEL_ROWS)('saved %s %s → %s', (kind, value, expected) => {
    expect(changeLabel(value, kind)).toBe(expected);
  });
});

describe('classifyDifference and changeLabel mapping', () => {
  it.each([
    ['decrease', 'estimatedSavings'],
    ['increase', 'estimatedIncrease'],
    ['noVisibleChange', 'noVisibleChange'],
  ] as const)('difference direction %s ↔ label %s of the exact negation', (direction, label) => {
    const samples = { decrease: -2.5, increase: 2.5, noVisibleChange: 0 } as const;
    for (const kind of KINDS) {
      const difference = samples[direction];
      expect(classifyDifference(difference, kind)).toBe(direction);
      expect(changeLabel(-difference, kind)).toBe(label);
    }
  });

  it('keeps energy and cost independent for one value', () => {
    expect([classifyDifference(0.4, 'energy'), classifyDifference(0.4, 'cost')]).toEqual([
      'increase',
      'noVisibleChange',
    ]);
    expect([classifyDifference(-0.004, 'energy'), classifyDifference(-0.004, 'cost')]).toEqual([
      'noVisibleChange',
      'noVisibleChange',
    ]);
  });

  it.each(LIMITS.flatMap((limit) => KINDS.map((kind) => [limit, kind] as const)))(
    'Out_Of_Range_Result of limit %s with kind %s → unknown',
    (limit, kind) => {
      for (const field of FIELDS) {
        const result = outOfRange(limit, field);
        expect(classifyDifference(result, kind)).toBe('unknown');
        expect(changeLabel(result, kind)).toBe('unknown');
      }
      const withId = outOfRange(limit, 'applianceEnergyKwh', 'a-1');
      expect(classifyDifference(withId, kind)).toBe('unknown');
      expect(changeLabel(withId, kind)).toBe('unknown');
    }
  );

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
    ['null', null],
    ['undefined', undefined],
    ['a numeric string', '1'],
    ['an empty string', ''],
    ['an array', [1]],
    ['a boolean', true],
    ['a bigint', 10n],
  ] as const)('invalid input %s → unknown without throwing', (_name, input) => {
    for (const kind of KINDS) {
      expect(classifyDifference(asGuardedNumber(input), kind)).toBe('unknown');
      expect(changeLabel(asGuardedNumber(input), kind)).toBe('unknown');
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Consistency with the Formatter (design §4.6.1: no second rounding implementation)
// ---------------------------------------------------------------------------------------------

describe('sign probes versus the Formatter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('builds exactly two probes: the Formatter options with only signDisplay replaced', async () => {
    vi.resetModules();
    // Load format.ts (and its imports) first, so only the constructions of change-labels.ts
    // are recorded after the spy is cleared.
    const format = await import('@/domain/formatting/format');
    const spy = vi.spyOn(Intl, 'NumberFormat');
    spy.mockClear();
    const labels = await import('@/domain/formatting/change-labels');

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0]).toStrictEqual([
      format.FORMAT_LOCALE,
      { ...format.ENERGY_FORMAT_OPTIONS, signDisplay: 'exceptZero' },
    ]);
    expect(spy.mock.calls[1]).toStrictEqual([
      format.FORMAT_LOCALE,
      { ...format.COST_FORMAT_OPTIONS, signDisplay: 'exceptZero' },
    ]);
    // The wrapped constructor still produces working probes.
    expect(labels.classifyDifference(-0.005, 'energy')).toBe('decrease');
    expect(labels.changeLabel(0.5, 'cost')).toBe('estimatedSavings');
  });

  it('uses the id-ID locale and replaces a signDisplay that is not exceptZero', () => {
    expect(FORMAT_LOCALE).toBe('id-ID');
    expect(ENERGY_FORMAT_OPTIONS.signDisplay).toBe('negative');
    expect(COST_FORMAT_OPTIONS.signDisplay).toBe('negative');
    expect(ENERGY_FORMAT_OPTIONS.signDisplay).not.toBe('exceptZero');
    expect(COST_FORMAT_OPTIONS.signDisplay).not.toBe('exceptZero');
  });

  it.each([
    ['energy', [0, -0, 0.004, -0.004, 0.005, -0.005, 0.0049999, 1.234, -1234.5]],
    ['cost', [0, -0, 0.4, -0.4, 0.5, -0.5, 0.49999, 1.5, -207900.4]],
  ] as const)(
    '%s: the zero text appears exactly when the direction is noVisibleChange',
    (kind, values) => {
      for (const value of values) {
        const isZeroText = formatterText(value, kind) === ZERO_TEXT[kind];
        expect(isZeroText, `${kind} ${value}`).toBe(
          classifyDifference(value, kind) === 'noVisibleChange'
        );
        expect(isZeroText, `${kind} ${value}`).toBe(changeLabel(value, kind) === 'noVisibleChange');
      }
    }
  );
});

describe('change-labels.ts source', () => {
  const sourcePath = fileURLToPath(
    new URL('../../../src/domain/formatting/change-labels.ts', import.meta.url)
  );
  /** Source without block and line comments, so the doc comments cannot trigger the checks. */
  const code = readFileSync(sourcePath, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/^\s*\/\/.*$/gmu, '');

  it.each([
    ['Math.round', /Math\.round/u],
    ['toFixed', /toFixed/u],
    ['Math.sign', /Math\.sign/u],
    ['Math.abs', /Math\.abs/u],
    ['an epsilon', /epsilon/iu],
    ['a fraction digits option', /fractionDigits/iu],
    ['a currency option', /currency\s*:/u],
  ])('contains no %s (no second precision or rounding rule)', (_name, pattern) => {
    expect(code).not.toMatch(pattern);
  });

  it('imports the locale and both option constants from ./format', () => {
    expect(code).toMatch(
      /import\s*\{[^}]*\bCOST_FORMAT_OPTIONS\b[^}]*\bENERGY_FORMAT_OPTIONS\b[^}]*\bFORMAT_LOCALE\b[^}]*\}\s*from\s*'\.\/format'/u
    );
  });
});
