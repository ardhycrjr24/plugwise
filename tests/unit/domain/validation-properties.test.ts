/**
 * Property tests of the validators (Task 10.3, design §13.3).
 *
 * - Property 10: validators and formatters are total. The validator half (Task 10.3) is groups 1
 *   to 3 of the test below; the formatter half (Task 12.3) is group 4 of the same test, so that
 *   Property 10 keeps exactly one test and one tag in the final inventory (design §13.3,
 *   tasks.md Task 12.3). `formatter.test.ts` therefore carries no Property 10 test.
 * - Property 11: validators report exactly the invalid fields.
 * - Property 12: form drafts round-trip to stored values.
 *
 * Example-based boundary tests live in `validation-boundaries.test.ts` (Task 10.2).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  formatCost,
  formatEnergy,
  formatLimitMessage,
  formatPercentageChange,
  formatPower,
  formatShare,
  type FormattedValue,
} from '@/domain/formatting/format';
import type { CalculationLimit } from '@/domain/models/calculation';
import {
  validateAppliance,
  validateApplianceDraft,
  validateOverride,
  validateOverrideInput,
  validateScenarioMeta,
  validateScenarioMetaDraft,
  validateSettings,
  validateSettingsDraft,
  type ScenarioMetaDraft,
} from '@/domain/validation';
import {
  APPLIANCE_CATEGORIES,
  type Appliance,
  type ApplianceDraft,
} from '@/domain/models/appliance';
import type { OverridableNumericField } from '@/domain/models/scenario';
import type { SettingsDraft } from '@/domain/models/settings';
import type { ValidationResult } from '@/domain/models/validation-result';
import {
  arbAppliance,
  arbBillingPeriodDays,
  arbDecimalText,
  arbDescription,
  arbHoursPerDay,
  arbInvalidValue,
  arbName,
  arbOverride,
  arbQuantity,
  arbSettings,
  type InvalidValueField,
} from '../../support/arbitraries';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------

/** Subsets for Property 11: the empty set and the full set are always reachable. */
function arbSubset<T>(items: readonly T[]): fc.Arbitrary<T[]> {
  return fc.oneof(
    { weight: 1, arbitrary: fc.constant<T[]>([]) },
    { weight: 1, arbitrary: fc.constant<T[]>([...items]) },
    { weight: 4, arbitrary: fc.subarray([...items]) }
  );
}

/** One invalid value per field of `subset`, in the same order. */
function arbInvalidValues(
  subset: readonly InvalidValueField[],
  billingPeriodDays: number
): fc.Arbitrary<unknown[]> {
  return fc.tuple(...subset.map((field) => arbInvalidValue(field, { billingPeriodDays })));
}

/** Zips fields with their replacement values into a record. */
function replacements(
  subset: readonly InvalidValueField[],
  values: readonly unknown[]
): Record<string, unknown> {
  return Object.fromEntries(subset.map((field, index) => [field, values[index]]));
}

// ---------------------------------------------------------------------------------------------
// Property 11
// ---------------------------------------------------------------------------------------------

/**
 * The text each validator puts in a field's message, as produced by the production code
 * (design §10.4). The category message "Choose a category." names the field in lower case.
 * `id` has no invalid-value generator in the support arbitraries and is not replaced.
 */
const APPLIANCE_FIELD_LABELS = {
  name: 'Name',
  category: 'category',
  powerWatts: 'Power',
  hoursPerDay: 'Hours per day',
  daysPerPeriod: 'Days per period',
  quantity: 'Quantity',
  description: 'Description',
} as const;

const SETTINGS_FIELD_LABELS = {
  tariffPerKwh: 'Tariff',
  currency: 'Currency',
  billingPeriodDays: 'Billing period',
  isExampleTariff: 'Example tariff flag',
} as const;

type ApplianceField = keyof typeof APPLIANCE_FIELD_LABELS;
type SettingsField = keyof typeof SETTINGS_FIELD_LABELS;

const APPLIANCE_FIELDS: readonly ApplianceField[] = [
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'description',
];
const SETTINGS_FIELDS: readonly SettingsField[] = [
  'tariffPerKwh',
  'currency',
  'billingPeriodDays',
  'isExampleTariff',
];

/**
 * Asserts that `errors` has exactly the keys of `subset`, one string message per key, and that
 * each message names its field with the label the validator uses.
 */
function expectExactErrors(
  result: ValidationResult<unknown>,
  subset: readonly string[],
  labels: Readonly<Record<string, string>>,
  context: string
): void {
  expect(Object.keys(result.errors).sort(), context).toEqual([...subset].sort());
  expect(result.isValid, context).toBe(subset.length === 0);
  for (const field of subset) {
    const message = result.errors[field];
    expect(typeof message, `${context} message of ${field}`).toBe('string');
    expect(message, `${context} message of ${field}`).toContain(labels[field]);
  }
}

/**
 * Field-for-field equality that also fails on an extra or missing key. `toStrictEqual` is not
 * used because `fc.record` may build objects with a null prototype, which it treats as different.
 */
function expectSameFields(actual: object, expected: object, context: string): void {
  expect(Object.keys(actual).sort(), context).toEqual(Object.keys(expected).sort());
  expect({ ...actual }, context).toEqual({ ...expected });
}

describe('Property 11: Validators report exactly the invalid fields', () => {
  // Feature: plugwise, Property 11: Validators report exactly the invalid fields
  // **Validates: Requirements 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.16, 8.1, 8.2, 8.3, 8.4, 8.8, 8.11, 39.1**
  it('validateAppliance returns errors keyed by exactly the replaced fields', () => {
    let runs = 0;
    let emptySubsets = 0;
    let fullSubsets = 0;
    const arbCase = fc
      .tuple(arbBillingPeriodDays, arbSubset(APPLIANCE_FIELDS))
      .chain(([billingPeriodDays, subset]) =>
        fc.record({
          billingPeriodDays: fc.constant(billingPeriodDays),
          subset: fc.constant(subset),
          appliance: arbAppliance(billingPeriodDays),
          invalid: arbInvalidValues(subset, billingPeriodDays),
        })
      );
    fc.assert(
      fc.property(arbCase, ({ billingPeriodDays, subset, appliance, invalid }) => {
        runs += 1;
        if (subset.length === 0) emptySubsets += 1;
        if (subset.length === APPLIANCE_FIELDS.length) fullSubsets += 1;
        const candidate = { ...appliance, ...replacements(subset, invalid) };
        const context = `billingPeriodDays=${billingPeriodDays} subset=${JSON.stringify(subset)} candidate=${fc.stringify(candidate)}`;
        const result = validateAppliance(candidate, { billingPeriodDays });
        expectExactErrors(result, subset, APPLIANCE_FIELD_LABELS, context);
        if (result.isValid) {
          expectSameFields(result.value, appliance, context);
        }
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(emptySubsets).toBeGreaterThan(0);
    expect(fullSubsets).toBeGreaterThan(0);
  });

  it('validateSettings returns errors keyed by exactly the replaced fields', () => {
    let runs = 0;
    let emptySubsets = 0;
    let fullSubsets = 0;
    const arbCase = arbSubset(SETTINGS_FIELDS).chain((subset) =>
      fc.record({
        subset: fc.constant(subset),
        settings: arbSettings,
        invalid: arbInvalidValues(subset, 366),
      })
    );
    fc.assert(
      fc.property(arbCase, ({ subset, settings, invalid }) => {
        runs += 1;
        if (subset.length === 0) emptySubsets += 1;
        if (subset.length === SETTINGS_FIELDS.length) fullSubsets += 1;
        const candidate = { ...settings, ...replacements(subset, invalid) };
        const context = `subset=${JSON.stringify(subset)} candidate=${fc.stringify(candidate)}`;
        const result = validateSettings(candidate);
        expectExactErrors(result, subset, SETTINGS_FIELD_LABELS, context);
        if (result.isValid) {
          expectSameFields(result.value, settings, context);
        }
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(emptySubsets).toBeGreaterThan(0);
    expect(fullSubsets).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 12
// ---------------------------------------------------------------------------------------------

const arbPadding: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(' ', '\t', '\n', '\u00a0'), { maxLength: 3 })
  .map((characters) => characters.join(''));

/** How the edit form writes numbers: `.` or `,` as decimal mark, optional outer whitespace. */
interface FormStyle {
  readonly separator: '.' | ',';
  readonly padding: readonly [string, string];
}

const arbFormStyle: fc.Arbitrary<FormStyle> = fc.record({
  separator: fc.constantFrom('.', ','),
  padding: fc.tuple(arbPadding, arbPadding),
});

/** Number as the form shows it: `String(n)` (no thousands separator, no exponent in range). */
function numberText(value: number, style: FormStyle): string {
  const [before, after] = style.padding;
  return `${before}${String(value).replace('.', style.separator)}${after}`;
}

/**
 * The edit-form prefill (requirement 2.1). No production helper exists: the prefill is a UI
 * concern, so the test builds the draft the way the form does. An absent description is empty
 * text; the outer whitespace of `style` pads the text fields too, which the draft layer trims.
 */
function toDraft(appliance: Appliance, style: FormStyle): ApplianceDraft {
  const [before, after] = style.padding;
  return {
    name: `${before}${appliance.name}${after}`,
    category: appliance.category,
    powerWatts: numberText(appliance.powerWatts, style),
    hoursPerDay: numberText(appliance.hoursPerDay, style),
    daysPerPeriod: numberText(appliance.daysPerPeriod, style),
    quantity: numberText(appliance.quantity, style),
    description:
      appliance.description === undefined
        ? before + after
        : `${before}${appliance.description}${after}`,
  };
}

/**
 * The value DP-7 says the form stores: name and description trimmed, an empty description
 * absent (design §10.3). Appliances that came out of a form already have this shape.
 */
function toStoredFields(appliance: Appliance): Omit<Appliance, 'id'> {
  const trimmed = appliance.description?.trim() ?? '';
  return {
    name: appliance.name.trim(),
    category: appliance.category,
    powerWatts: appliance.powerWatts,
    hoursPerDay: appliance.hoursPerDay,
    daysPerPeriod: appliance.daysPerPeriod,
    quantity: appliance.quantity,
    ...(trimmed === '' ? {} : { description: trimmed }),
  };
}

describe('Property 12: Form drafts round-trip to stored values', () => {
  // Feature: plugwise, Property 12: Form drafts round-trip to stored values
  // **Validates: Requirements 1.7, 2.1**
  it('a stored Appliance prefilled into the form validates to the same fields', () => {
    let canonicalRuns = 0;
    let runs = 0;
    let absentDescriptions = 0;
    const arbCase = arbBillingPeriodDays.chain((billingPeriodDays) =>
      fc.record({
        billingPeriodDays: fc.constant(billingPeriodDays),
        appliance: arbAppliance(billingPeriodDays),
        style: arbFormStyle,
      })
    );
    // Part 1: any valid Appliance, including one with outer whitespace or an empty description.
    // The result is the stored form of it (DP-7), field for field.
    fc.assert(
      fc.property(arbCase, ({ billingPeriodDays, appliance, style }) => {
        runs += 1;
        const context = `billingPeriodDays=${billingPeriodDays} style=${JSON.stringify(style)} appliance=${fc.stringify(appliance)}`;
        const result = validateApplianceDraft(toDraft(appliance, style), { billingPeriodDays });
        expect(result.isValid, context).toBe(true);
        if (result.isValid) {
          const expected = toStoredFields(appliance);
          expectSameFields(result.value, expected, context);
          expect('description' in result.value, context).toBe(expected.description !== undefined);
        }
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    // Part 2: an Appliance that is already in stored form comes back unchanged (1.7, 2.1).
    fc.assert(
      fc.property(arbCase, ({ billingPeriodDays, appliance, style }) => {
        canonicalRuns += 1;
        const stored = toStoredFields(appliance);
        const storedAppliance: Appliance = { id: appliance.id, ...stored };
        if (storedAppliance.description === undefined) absentDescriptions += 1;
        const context = `billingPeriodDays=${billingPeriodDays} style=${JSON.stringify(style)} stored=${fc.stringify(storedAppliance)}`;
        const result = validateApplianceDraft(toDraft(storedAppliance, style), {
          billingPeriodDays,
        });
        expect(result.isValid, context).toBe(true);
        if (result.isValid) {
          expectSameFields(result.value, stored, context);
        }
      }),
      { numRuns: 100 }
    );
    expect(canonicalRuns).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(absentDescriptions).toBeGreaterThan(0);
  });

  it('settings text round-trips to the stored tariff and billing period (isExampleTariff is not a draft input)', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbSettings, arbFormStyle, (settings, style) => {
        runs += 1;
        const draft: SettingsDraft = {
          tariffPerKwh: numberText(settings.tariffPerKwh, style),
          currency: settings.currency,
          billingPeriodDays: numberText(settings.billingPeriodDays, style),
        };
        const context = `settings=${fc.stringify(settings)} draft=${JSON.stringify(draft)}`;
        const result = validateSettingsDraft(draft);
        expect(result.isValid, context).toBe(true);
        if (result.isValid) {
          expectSameFields(
            result.value,
            {
              tariffPerKwh: settings.tariffPerKwh,
              currency: settings.currency,
              billingPeriodDays: settings.billingPeriodDays,
            },
            context
          );
        }
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 10 (validator half)
// ---------------------------------------------------------------------------------------------

/**
 * The draft validators are typed over strings, but they promise to treat any other value as
 * empty text (design §10.1; `readText` in `appliance.ts`). This is the one place that feeds them
 * anything else: a typed generator cannot express "a draft whose fields are not strings".
 */
function asType<T>(value: unknown): T {
  return value as T;
}

/**
 * Checks the `ValidationResult` contract (6.14): `isValid` is true exactly when `errors` is
 * empty; a valid result carries a `value` and a failure carries none; every message is a string.
 * Returns whether the result was valid.
 */
function expectTotalValidator(
  name: string,
  run: () => ValidationResult<unknown>,
  context: string
): boolean {
  // A throwing validator propagates the error and fails the property; fast-check reports the input.
  const result = run();
  const errorKeys = Object.keys(result.errors);
  const message = `${name} for ${context}`;
  expect(typeof result.isValid, message).toBe('boolean');
  expect(result.isValid, message).toBe(errorKeys.length === 0);
  expect('value' in result, message).toBe(result.isValid);
  for (const key of errorKeys) {
    expect(typeof result.errors[key], `${message} message of ${key}`).toBe('string');
  }
  return result.isValid;
}

const ANY_OPTIONS = {
  withBigInt: true,
  withBoxedValues: true,
  withDate: true,
  withMap: true,
  withNullPrototype: true,
  withObjectString: true,
  withSet: true,
  withSparseArray: true,
  withTypedArray: true,
} as const;

/** Every field name any validator reads, plus keys that are special for objects. */
const FIELD_NAMES = [
  'id',
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'description',
  'tariffPerKwh',
  'currency',
  'billingPeriodDays',
  'isExampleTariff',
  'isExcluded',
  '__proto__',
  'constructor',
] as const;

/** Anything a caller could hand to a value-layer validator. */
const arbWildValue: fc.Arbitrary<unknown> = fc.oneof(
  fc.anything(),
  fc.anything(ANY_OPTIONS),
  fc.constantFrom<unknown>(
    null,
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -0,
    [],
    {},
    () => 1,
    Symbol('wild'),
    Symbol.for('wild')
  ),
  fc.bigInt(),
  fc.oneof(
    ...(
      [
        'name',
        'category',
        'description',
        'powerWatts',
        'hoursPerDay',
        'daysPerPeriod',
        'quantity',
        'tariffPerKwh',
        'billingPeriodDays',
        'currency',
        'isExampleTariff',
      ] as const
    ).map((field) => arbInvalidValue(field))
  ),
  // Objects with the right keys and wrong field types, with and without prototype tricks.
  fc.dictionary(fc.constantFrom(...FIELD_NAMES), fc.anything(ANY_OPTIONS)),
  fc.dictionary(fc.constantFrom(...FIELD_NAMES), fc.oneof(fc.bigInt(), fc.constant(Symbol('f'))))
);

/** `billingPeriodDays` options: every kind of number, including NaN, 0, negative and fractions. */
const arbWildOptions: fc.Arbitrary<{ billingPeriodDays: number }> = fc.record({
  billingPeriodDays: fc.oneof(
    fc.double(),
    fc.integer(),
    arbBillingPeriodDays,
    fc.constantFrom(0, -1, -0, 0.5, 365.5, 367, Number.NaN, Number.POSITIVE_INFINITY)
  ),
});

/** Options under which every generated valid Appliance and Override passes. */
const MAX_PERIOD_OPTIONS = { billingPeriodDays: 366 } as const;

const arbValidScenarioMeta = fc.record({ name: arbName, description: arbDescription });

/** Words no formatter output may ever contain (11.10). */
const FORBIDDEN_OUTPUT_WORDS = ['NaN', 'Infinity', 'undefined', 'null'] as const;

/** The five value formatters, which share one contract (design §4.6, rule 1). */
const VALUE_FORMATTERS = [
  { name: 'formatEnergy', format: formatEnergy, acceptsNull: false },
  { name: 'formatCost', format: formatCost, acceptsNull: false },
  { name: 'formatPercentageChange', format: formatPercentageChange, acceptsNull: true },
  { name: 'formatShare', format: formatShare, acceptsNull: false },
  { name: 'formatPower', format: formatPower, acceptsNull: false },
] as const;

const ALL_CALCULATION_LIMITS: readonly CalculationLimit[] = [
  'maxEnergyKwh',
  'maxCostIdr',
  'percentageNotFinite',
];

/** Text of a result, or null for an `error` result, which carries none. */
function textOf(result: FormattedValue): string | null {
  return result.kind === 'error' ? null : result.text;
}

/** Out_Of_Range_Results as the calculators produce them (39.2), with every limit. */
const arbOutOfRangeResult: fc.Arbitrary<unknown> = fc.record({
  kind: fc.constant('outOfRange'),
  limit: fc.constantFrom(...ALL_CALCULATION_LIMITS),
  field: fc.constantFrom('totalEnergyKwh', 'totalEstimatedCost', 'applianceEnergyKwh'),
});

/** Every kind of number, finite or not, plus the huge and tiny doubles that stress `Intl`. */
const arbWildNumber: fc.Arbitrary<number> = fc.oneof(
  fc.double(),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.integer(),
  fc.constantFrom(
    -0,
    0,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.MAX_VALUE,
    -Number.MAX_VALUE,
    Number.MIN_VALUE,
    1e21,
    1e-7
  )
);

/** Input of the formatters: wild values, numbers, `null`, and Out_Of_Range_Results. */
const arbFormatterInput: fc.Arbitrary<unknown> = fc.oneof(
  arbWildValue,
  fc.anything(),
  arbWildNumber,
  arbOutOfRangeResult,
  fc.constantFrom<unknown>(null, undefined)
);

/**
 * The contract of design §4.6 rule 1, stated independently of the implementation: a finite number
 * formats to text, an Out_Of_Range_Result gives `outOfRange`, `null` gives `notApplicable` for
 * percentages only, and anything else gives `error`.
 */
function expectedKind(value: unknown, acceptsNull: boolean): FormattedValue['kind'] {
  if (typeof value === 'number') return Number.isFinite(value) ? 'text' : 'error';
  if (value === null) return acceptsNull ? 'notApplicable' : 'error';
  const isOutOfRange = typeof value === 'object' && 'kind' in value && value.kind === 'outOfRange';
  return isOutOfRange ? 'outOfRange' : 'error';
}

describe('Property 10: Validators and formatters are total', () => {
  // Feature: plugwise, Property 10: Validators and formatters are total
  // **Validates: Requirements 6.14, 11.10**
  // Groups 1 to 3 are the validator half (Task 10.3). Group 4 is the formatter half (Task 12.3).
  // Both halves stay in this ONE test so that Property 10 has exactly one tag and one test;
  // `formatter.test.ts` must not create a second Property 10 test.
  it('every validator and every format function returns a consistent result without throwing', () => {
    const validCounts = { appliance: 0, settings: 0, override: 0, scenarioMeta: 0 };
    let invalidCount = 0;
    let valueRuns = 0;

    // Value layer: candidate of unknown type plus arbitrary options.
    const arbValueCase = fc.record({
      wild: arbWildValue,
      options: fc.oneof(
        { weight: 1, arbitrary: fc.constant<{ billingPeriodDays: number }>(MAX_PERIOD_OPTIONS) },
        { weight: 2, arbitrary: arbWildOptions }
      ),
      appliance: fc.oneof(arbWildValue, arbAppliance(366)),
      settings: fc.oneof(arbWildValue, arbSettings),
      override: fc.oneof(arbWildValue, arbOverride(366)),
      scenarioMeta: fc.oneof(arbWildValue, arbValidScenarioMeta),
    });
    fc.assert(
      fc.property(arbValueCase, (input) => {
        valueRuns += 1;
        const context = fc.stringify(input);
        const outcomes = [
          ['validateAppliance(wild)', () => validateAppliance(input.wild, input.options)],
          ['validateSettings(wild)', () => validateSettings(input.wild)],
          ['validateOverride(wild)', () => validateOverride(input.wild, input.options)],
          ['validateScenarioMeta(wild)', () => validateScenarioMeta(input.wild)],
        ] as const;
        for (const [name, run] of outcomes) {
          if (!expectTotalValidator(name, run, context)) invalidCount += 1;
        }
        const appliance = expectTotalValidator(
          'validateAppliance',
          () => validateAppliance(input.appliance, input.options),
          context
        );
        const settings = expectTotalValidator(
          'validateSettings',
          () => validateSettings(input.settings),
          context
        );
        const override = expectTotalValidator(
          'validateOverride',
          () => validateOverride(input.override, input.options),
          context
        );
        const scenarioMeta = expectTotalValidator(
          'validateScenarioMeta',
          () => validateScenarioMeta(input.scenarioMeta),
          context
        );
        validCounts.appliance += appliance ? 1 : 0;
        validCounts.settings += settings ? 1 : 0;
        validCounts.override += override ? 1 : 0;
        validCounts.scenarioMeta += scenarioMeta ? 1 : 0;
      }),
      { numRuns: 100 }
    );
    expect(valueRuns).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(invalidCount).toBeGreaterThan(0);
    expect(validCounts.appliance).toBeGreaterThan(0);
    expect(validCounts.settings).toBeGreaterThan(0);
    expect(validCounts.override).toBeGreaterThan(0);
    expect(validCounts.scenarioMeta).toBeGreaterThan(0);

    // Group 2: typed draft validators on arbitrary text.
    let draftRuns = 0;
    const draftValidCounts = { appliance: 0, settings: 0, override: 0, scenarioMeta: 0 };
    let draftInvalidCount = 0;
    const arbDraftText: fc.Arbitrary<string> = fc.oneof(
      fc.string(),
      fc.string({ unit: 'binary', maxLength: 30 }),
      arbDecimalText,
      // Long digit strings parse to Infinity, which the value rules must reject (6.11).
      fc.string({ unit: fc.constantFrom(...'0123456789'), minLength: 300, maxLength: 700 }),
      fc
        .tuple(
          fc.string({ unit: fc.constantFrom(...'0123456789'), minLength: 1, maxLength: 400 }),
          fc.constantFrom('.', ','),
          fc.string({ unit: fc.constantFrom(...'0123456789'), minLength: 1, maxLength: 400 })
        )
        .map(([whole, separator, fraction]) => `${whole}${separator}${fraction}`),
      fc.constantFrom('', ' ', '\u00a0', '0', '-0', '1e3', 'NaN', 'Infinity', '__proto__')
    );
    const arbApplianceDraft: fc.Arbitrary<ApplianceDraft> = fc.oneof(
      fc.record({
        name: arbDraftText,
        category: fc.oneof(fc.constantFrom(...APPLIANCE_CATEGORIES), arbDraftText),
        powerWatts: arbDraftText,
        hoursPerDay: arbDraftText,
        daysPerPeriod: arbDraftText,
        quantity: arbDraftText,
        description: arbDraftText,
      }),
      fc
        .tuple(arbAppliance(366), arbFormStyle)
        .map(([appliance, style]) => toDraft(appliance, style))
    );
    const arbSettingsDraft: fc.Arbitrary<SettingsDraft> = fc.oneof(
      fc.record({
        tariffPerKwh: arbDraftText,
        currency: fc.oneof(fc.constant('IDR'), arbDraftText),
        billingPeriodDays: arbDraftText,
      }),
      fc.tuple(arbSettings, arbFormStyle).map(([settings, style]) => ({
        tariffPerKwh: numberText(settings.tariffPerKwh, style),
        currency: settings.currency,
        billingPeriodDays: numberText(settings.billingPeriodDays, style),
      }))
    );
    const arbScenarioDraft: fc.Arbitrary<ScenarioMetaDraft> = fc.oneof(
      fc.record({ name: arbDraftText, description: arbDraftText }),
      arbValidScenarioMeta
    );
    const arbOverrideInput = fc.oneof(
      fc.tuple(
        fc.constantFrom<OverridableNumericField>('hoursPerDay', 'daysPerPeriod', 'quantity'),
        arbDraftText
      ),
      fc.tuple(fc.constant<OverridableNumericField>('hoursPerDay'), arbHoursPerDay.map(String)),
      fc.tuple(
        fc.constant<OverridableNumericField>('daysPerPeriod'),
        fc.integer({ min: 1, max: 366 }).map(String)
      ),
      fc.tuple(fc.constant<OverridableNumericField>('quantity'), arbQuantity.map(String))
    );
    const arbDraftCase = fc.record({
      appliance: arbApplianceDraft,
      settings: arbSettingsDraft,
      scenarioMeta: arbScenarioDraft,
      overrideInput: arbOverrideInput,
      options: fc.oneof(
        { weight: 1, arbitrary: fc.constant<{ billingPeriodDays: number }>(MAX_PERIOD_OPTIONS) },
        { weight: 2, arbitrary: arbWildOptions }
      ),
    });
    fc.assert(
      fc.property(arbDraftCase, (input) => {
        draftRuns += 1;
        const context = fc.stringify(input);
        const [field, raw] = input.overrideInput;
        const results = [
          expectTotalValidator(
            'validateApplianceDraft',
            () => validateApplianceDraft(input.appliance, input.options),
            context
          ),
          expectTotalValidator(
            'validateSettingsDraft',
            () => validateSettingsDraft(input.settings),
            context
          ),
          expectTotalValidator(
            'validateOverrideInput',
            () => validateOverrideInput(field, raw, input.options),
            context
          ),
          expectTotalValidator(
            'validateScenarioMetaDraft',
            () => validateScenarioMetaDraft(input.scenarioMeta),
            context
          ),
        ];
        draftValidCounts.appliance += results[0] ? 1 : 0;
        draftValidCounts.settings += results[1] ? 1 : 0;
        draftValidCounts.override += results[2] ? 1 : 0;
        draftValidCounts.scenarioMeta += results[3] ? 1 : 0;
        draftInvalidCount += results.filter((isValid) => !isValid).length;
      }),
      { numRuns: 100 }
    );
    expect(draftRuns).toBeGreaterThanOrEqual(MIN_RUNS);
    expect(draftInvalidCount).toBeGreaterThan(0);
    expect(draftValidCounts.appliance).toBeGreaterThan(0);
    expect(draftValidCounts.settings).toBeGreaterThan(0);
    expect(draftValidCounts.override).toBeGreaterThan(0);
    expect(draftValidCounts.scenarioMeta).toBeGreaterThan(0);

    // Group 3: draft validators fed non-string fields (through the asType helper).
    let nonStringRuns = 0;
    const arbAnyFields = <K extends string>(keys: readonly K[]): fc.Arbitrary<unknown> =>
      fc.oneof(
        fc.anything(ANY_OPTIONS),
        fc.constantFrom<unknown>(null, undefined, Symbol('draft'), 1n),
        fc.dictionary(fc.constantFrom(...keys), fc.anything(ANY_OPTIONS))
      );
    const arbCase = fc.record({
      appliance: arbAnyFields([
        'name',
        'category',
        'powerWatts',
        'hoursPerDay',
        'daysPerPeriod',
        'quantity',
        'description',
      ]),
      settings: arbAnyFields(['tariffPerKwh', 'currency', 'billingPeriodDays']),
      scenarioMeta: arbAnyFields(['name', 'description']),
      field: fc.constantFrom<OverridableNumericField>('hoursPerDay', 'daysPerPeriod', 'quantity'),
      raw: fc.anything(ANY_OPTIONS),
      options: arbWildOptions,
    });
    fc.assert(
      fc.property(arbCase, (input) => {
        nonStringRuns += 1;
        const context = fc.stringify(input);
        expectTotalValidator(
          'validateApplianceDraft',
          () => validateApplianceDraft(asType<ApplianceDraft>(input.appliance), input.options),
          context
        );
        expectTotalValidator(
          'validateSettingsDraft',
          () => validateSettingsDraft(asType<SettingsDraft>(input.settings)),
          context
        );
        expectTotalValidator(
          'validateOverrideInput',
          () => validateOverrideInput(input.field, asType<string>(input.raw), input.options),
          context
        );
        expectTotalValidator(
          'validateScenarioMetaDraft',
          () => validateScenarioMetaDraft(asType<ScenarioMetaDraft>(input.scenarioMeta)),
          context
        );
      }),
      { numRuns: 100 }
    );
    expect(nonStringRuns).toBeGreaterThanOrEqual(MIN_RUNS);

    // Group 4 (Task 12.3): every format function returns a FormattedValue without throwing.
    let formatterRuns = 0;
    const kindCounts: Record<FormattedValue['kind'], number> = {
      text: 0,
      notApplicable: 0,
      outOfRange: 0,
      error: 0,
    };
    fc.assert(
      fc.property(arbFormatterInput, (input) => {
        formatterRuns += 1;
        const context = fc.stringify(input);
        for (const { name, format, acceptsNull } of VALUE_FORMATTERS) {
          // A throwing formatter propagates the error and fails the property with the input.
          const result = format(input);
          const message = `${name}(${context})`;
          expect(result.kind, message).toBe(expectedKind(input, acceptsNull));
          const text = textOf(result);
          if (text === null) {
            expect('text' in result, message).toBe(false);
          } else {
            expect(text.length, message).toBeGreaterThan(0);
            for (const word of FORBIDDEN_OUTPUT_WORDS) {
              expect(text.includes(word), `${message} contains ${word}: ${text}`).toBe(false);
            }
          }
          kindCounts[result.kind] += 1;
        }
        for (const limit of ALL_CALCULATION_LIMITS) {
          const limitMessage = formatLimitMessage(limit);
          expect(typeof limitMessage, limit).toBe('string');
          for (const word of FORBIDDEN_OUTPUT_WORDS) {
            expect(limitMessage.includes(word), `${limit} contains ${word}`).toBe(false);
          }
        }
      }),
      { numRuns: 100 }
    );
    expect(formatterRuns).toBeGreaterThanOrEqual(MIN_RUNS);
    // The generator must reach every kind, otherwise the totality claim covers too little.
    expect(kindCounts.text).toBeGreaterThan(0);
    expect(kindCounts.notApplicable).toBeGreaterThan(0);
    expect(kindCounts.outOfRange).toBeGreaterThan(0);
    expect(kindCounts.error).toBeGreaterThan(0);
  });
});
