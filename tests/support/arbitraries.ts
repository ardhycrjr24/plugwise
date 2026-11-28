/**
 * Shared fast-check arbitraries (design §13.3), all within the D-15 input bounds of
 * `src/domain/models/limits.ts`. Numbers with at most 2 decimal places are generated as an
 * integer divided by 100, which yields the same double as typing the decimal.
 */
import * as fc from 'fast-check';

import { ID_PATTERN, isValidId } from '@/domain/factories/id-format';
import { APPLIANCE_CATEGORIES, type Appliance } from '@/domain/models/appliance';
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
import type { PersistedData } from '@/domain/models/data-set';
import type { ApplianceOverride, OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';

/** Shared settings of every property run (§13.3: explicit in each test). */
export const PROPERTY_NUM_RUNS = 100;

// ---------------------------------------------------------------------------------------------
// Numeric fields
// ---------------------------------------------------------------------------------------------

/** Integer 1–366, biased to 1, 28, 30, 31, 365, 366. */
export const arbBillingPeriodDays: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(1, 28, 30, 31, 365, 366) },
  { weight: 3, arbitrary: fc.integer({ min: 1, max: MAX_BILLING_PERIOD_DAYS }) }
);

/** 0.10–50,000.00 W with at most 2 decimal places, biased to both bounds. */
export const arbPowerWatts: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(MIN_POWER_WATTS, MAX_POWER_WATTS) },
  { weight: 6, arbitrary: fc.integer({ min: 10, max: 5_000_000 }).map((cents) => cents / 100) }
);

/** 0.01–24.00 h with at most 2 decimal places, biased to both bounds. */
export const arbHoursPerDay: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(MIN_HOURS_PER_DAY, MAX_HOURS_PER_DAY) },
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 2_400 }).map((hundredths) => hundredths / 100) }
);

/** Integer 1–`billingPeriodDays`. */
export function arbDaysPerPeriod(billingPeriodDays: number): fc.Arbitrary<number> {
  return fc.integer({ min: 1, max: billingPeriodDays });
}

/** Integer 1–100. */
export const arbQuantity: fc.Arbitrary<number> = fc.integer({ min: 1, max: MAX_QUANTITY });

/** 0–100,000.00 Rp per kWh with at most 2 decimal places, biased to 0 and 100,000. */
export const arbTariff: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(0, MAX_TARIFF_PER_KWH) },
  { weight: 6, arbitrary: fc.integer({ min: 0, max: 10_000_000 }).map((cents) => cents / 100) }
);

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

const SURROGATE_START = 0xd800;
const SURROGATE_COUNT = 0x800;
const LAST_BMP_CODE_POINT = 0xffff;
const FIRST_ASTRAL_CODE_POINT = 0x10000;
const LAST_CODE_POINT = 0x10ffff;

/** One code point from the full Unicode range except lone surrogates, astral planes included. */
const arbCodePoint: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.integer({ min: 0x20, max: 0x7e }).map((c) => String.fromCodePoint(c)),
  },
  {
    weight: 3,
    arbitrary: fc
      .integer({ min: 0, max: LAST_BMP_CODE_POINT - SURROGATE_COUNT })
      .map((c) => String.fromCodePoint(c >= SURROGATE_START ? c + SURROGATE_COUNT : c)),
  },
  {
    weight: 2,
    arbitrary: fc.integer({ min: 0x1f300, max: 0x1faff }).map((c) => String.fromCodePoint(c)),
  },
  {
    weight: 2,
    arbitrary: fc
      .integer({ min: FIRST_ASTRAL_CODE_POINT, max: LAST_CODE_POINT })
      .map((c) => String.fromCodePoint(c)),
  }
);

/**
 * Text of `min`–`max` code points (counted as code points, not UTF-16 units) from full Unicode
 * including astral and non-ASCII characters. About one case in thirteen has exactly `max`
 * code points.
 */
export function arbText(max: number, min: 0 | 1 = 0): fc.Arbitrary<string> {
  return fc.oneof(
    { weight: 12, arbitrary: fc.string({ unit: arbCodePoint, minLength: min, maxLength: max }) },
    { weight: 1, arbitrary: fc.string({ unit: arbCodePoint, minLength: max, maxLength: max }) }
  );
}

/** True when the text has at least one non-whitespace character (`trim()` semantics). */
function hasNonWhitespace(text: string): boolean {
  return /\S/u.test(text);
}

/** 1–100 code points, never whitespace-only (6.2, 17.2). */
export const arbName: fc.Arbitrary<string> = arbText(MAX_NAME_LENGTH, 1).filter(hasNonWhitespace);

/** 0–500 code points; empty is valid (6.10). */
export const arbDescription: fc.Arbitrary<string> = arbText(MAX_DESCRIPTION_LENGTH);

const ID_CHARACTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'];

/** An id accepted by `ID_PATTERN` and not one of the forbidden names (DP-10). */
export const arbId: fc.Arbitrary<string> = fc
  .string({ unit: fc.constantFrom(...ID_CHARACTERS), minLength: 1, maxLength: 100 })
  .filter((id) => ID_PATTERN.test(id) && isValidId(id));

// ---------------------------------------------------------------------------------------------
// Appliances, settings, overrides, scenarios
// ---------------------------------------------------------------------------------------------

/** Valid Appliance for a billing period; `description` is present or absent. */
export function arbAppliance(billingPeriodDays: number): fc.Arbitrary<Appliance> {
  return fc.record(
    {
      id: arbId,
      name: arbName,
      category: fc.constantFrom(...APPLIANCE_CATEGORIES),
      powerWatts: arbPowerWatts,
      hoursPerDay: arbHoursPerDay,
      daysPerPeriod: arbDaysPerPeriod(billingPeriodDays),
      quantity: arbQuantity,
      description: arbDescription,
    },
    {
      requiredKeys: [
        'id',
        'name',
        'category',
        'powerWatts',
        'hoursPerDay',
        'daysPerPeriod',
        'quantity',
      ],
    }
  );
}

/**
 * Appliances with unique ids, `minLength`–`maxLength` long (default 0–200). About one case in ten
 * has exactly `maxLength` entries so the 200-Appliance boundary is reached.
 */
export function arbApplianceList(
  billingPeriodDays: number,
  minLength = 0,
  maxLength: number = MAX_APPLIANCES
): fc.Arbitrary<Appliance[]> {
  const listOf = (lower: number, upper: number): fc.Arbitrary<Appliance[]> =>
    fc.uniqueArray(arbAppliance(billingPeriodDays), {
      selector: (appliance) => appliance.id,
      minLength: lower,
      maxLength: upper,
    });
  return fc.oneof(
    { weight: 9, arbitrary: listOf(minLength, maxLength) },
    { weight: 1, arbitrary: listOf(maxLength, maxLength) }
  );
}

/** An Override with every key optional; `{}` is possible. No `powerWatts` key exists (D-2). */
export function arbOverride(billingPeriodDays: number): fc.Arbitrary<ApplianceOverride> {
  return fc.record(
    {
      hoursPerDay: arbHoursPerDay,
      daysPerPeriod: arbDaysPerPeriod(billingPeriodDays),
      quantity: arbQuantity,
      isExcluded: fc.boolean(),
    },
    { requiredKeys: [] }
  );
}

function hasOverrideField(override: ApplianceOverride): boolean {
  return Object.keys(override).length > 0;
}

function largestDays(appliances: readonly Appliance[]): number {
  return appliances.reduce((largest, appliance) => Math.max(largest, appliance.daysPerPeriod), 1);
}

function arbOverrideEntries(
  ids: readonly string[],
  billingPeriodDays: number
): fc.Arbitrary<OverrideMap> {
  if (ids.length === 0) return fc.constant({});
  return fc
    .uniqueArray(
      fc.tuple(fc.constantFrom(...ids), arbOverride(billingPeriodDays).filter(hasOverrideField)),
      { selector: ([id]) => id, maxLength: ids.length }
    )
    .map((entries) => Object.fromEntries(entries));
}

/**
 * Override map keyed by ids of `appliances`, each Override with at least one field (17.12).
 * `billingPeriodDays` bounds the `daysPerPeriod` override and defaults to the largest
 * `daysPerPeriod` among the Appliances, which is always valid.
 */
export function arbOverrideMap(
  appliances: readonly Appliance[],
  billingPeriodDays: number = largestDays(appliances)
): fc.Arbitrary<OverrideMap> {
  return arbOverrideEntries(
    appliances.map((appliance) => appliance.id),
    billingPeriodDays
  );
}

/** Like `arbOverrideMap`, plus 1–3 keys of ids that belong to no Appliance (orphans, 5.5). */
export function arbOverrideMapWithOrphans(
  appliances: readonly Appliance[],
  billingPeriodDays: number = largestDays(appliances)
): fc.Arbitrary<OverrideMap> {
  const known = new Set(appliances.map((appliance) => appliance.id));
  const orphans = fc.uniqueArray(
    arbId.filter((id) => !known.has(id)),
    { minLength: 1, maxLength: 3 }
  );
  return fc
    .tuple(
      arbOverrideMap(appliances, billingPeriodDays),
      orphans,
      fc.array(arbOverride(billingPeriodDays).filter(hasOverrideField), {
        minLength: 3,
        maxLength: 3,
      })
    )
    .map(([base, orphanIds, orphanOverrides]) => {
      const entries = orphanIds.map((id, index) => [id, orphanOverrides[index] ?? {}] as const);
      return { ...base, ...Object.fromEntries(entries) };
    });
}

/** Electricity settings within D-15 (currency is always IDR). */
export const arbSettings: fc.Arbitrary<ElectricitySettings> = fc.record({
  tariffPerKwh: arbTariff,
  currency: fc.constant('IDR' as const),
  billingPeriodDays: arbBillingPeriodDays,
  isExampleTariff: fc.boolean(),
});

const ARB_CREATED_AT: fc.Arbitrary<string> = fc
  .date({
    min: new Date('2000-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

function arbScenario(
  appliances: readonly Appliance[],
  billingPeriodDays: number
): fc.Arbitrary<Scenario> {
  return fc.record({
    id: arbId,
    name: arbName,
    description: arbDescription,
    applianceOverrides: arbOverrideMap(appliances, billingPeriodDays),
    createdAt: ARB_CREATED_AT,
  });
}

/**
 * Round_Trip_Valid_Data (25.4): 0–200 Appliances, 0–50 Scenarios (empty override maps possible,
 * `isExcluded: true` possible), texts up to their maximum length, fractional hours, tariff 0.
 * Every Override key is the id of an Appliance in the same data, ids are unique per list, and the
 * Appliances respect the included `billingPeriodDays`.
 */
export const arbPersistedData: fc.Arbitrary<PersistedData> = fc
  .tuple(arbSettings, fc.boolean())
  .chain(([settings, isDemoData]) =>
    arbApplianceList(settings.billingPeriodDays).chain((appliances) =>
      fc
        .uniqueArray(arbScenario(appliances, settings.billingPeriodDays), {
          selector: (scenario) => scenario.id,
          maxLength: MAX_SCENARIOS,
        })
        .map((scenarios) => ({ appliances, settings, scenarios, isDemoData }))
    )
  );

// ---------------------------------------------------------------------------------------------
// Invalid values
// ---------------------------------------------------------------------------------------------

export type InvalidValueField =
  | 'name'
  | 'category'
  | 'description'
  | 'powerWatts'
  | 'hoursPerDay'
  | 'daysPerPeriod'
  | 'quantity'
  | 'tariffPerKwh'
  | 'billingPeriodDays'
  | 'currency'
  | 'isExampleTariff';

export type InvalidValueCategory =
  | 'notANumber'
  | 'positiveInfinity'
  | 'negativeInfinity'
  | 'minusOne'
  | 'zero'
  | 'belowMinimum'
  | 'aboveMaximum'
  | 'tooManyDecimals'
  | 'nonInteger'
  | 'numericString'
  | 'null'
  | 'object'
  | 'whitespaceString'
  | 'emptyString'
  | 'tooLong'
  | 'notACategory'
  | 'wrongCurrency'
  | 'notBoolean'
  | 'number';

export interface InvalidValueContext {
  /** Needed by `daysPerPeriod`: values above it are invalid. Defaults to 366. */
  readonly billingPeriodDays?: number;
}

const WHITESPACE_CHARACTERS = [' ', '\t', '\n', '\r', '\u00a0', '\u2003', '\u3000'] as const;

/** Non-empty whitespace-only text, including U+00A0, tabs, and line breaks. */
const arbWhitespaceString: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...WHITESPACE_CHARACTERS), { minLength: 1, maxLength: 6 })
  .map((characters) => characters.join(''));

const arbNumericString: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom('5', '0', '12.5', '1e3', '24', '-1'),
  fc.double({ noNaN: true, noDefaultInfinity: true, min: 0, max: 1e6 }).map((n) => String(n))
);

const arbObject: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom<unknown>({}, [], { value: 1 }),
  fc.object({ maxDepth: 1, maxKeys: 3 }),
  fc.array(fc.integer(), { maxLength: 3 })
);

interface NumericInvalidSpec {
  readonly belowMinimum?: readonly number[];
  readonly aboveMaximum: readonly number[];
  readonly zeroIsInvalid: boolean;
  /** Invalid because of more than 2 decimal places (D-15). */
  readonly tooManyDecimals?: fc.Arbitrary<number>;
  /** Invalid because the field takes whole numbers. */
  readonly isInteger: boolean;
}

/** 3-decimal values: an integer of thousandths that is not a multiple of ten. */
function arbThousandths(min: number, max: number, fixed: readonly number[]): fc.Arbitrary<number> {
  return fc.oneof(
    fc.constantFrom(...fixed),
    fc
      .integer({ min: Math.round(min * 1000), max: Math.round(max * 1000) })
      .filter((thousandths) => thousandths % 10 !== 0)
      .map((thousandths) => thousandths / 1000)
  );
}

function numericSpec(
  field:
    | 'powerWatts'
    | 'hoursPerDay'
    | 'daysPerPeriod'
    | 'quantity'
    | 'tariffPerKwh'
    | 'billingPeriodDays',
  billingPeriodDays: number
): NumericInvalidSpec {
  switch (field) {
    case 'powerWatts':
      return {
        belowMinimum: [0.09],
        aboveMaximum: [50_000.01],
        zeroIsInvalid: true,
        tooManyDecimals: arbThousandths(MIN_POWER_WATTS, MAX_POWER_WATTS, [12.345, 1444.705]),
        isInteger: false,
      };
    case 'hoursPerDay':
      return {
        belowMinimum: [0.009],
        aboveMaximum: [24.01],
        zeroIsInvalid: true,
        tooManyDecimals: arbThousandths(MIN_HOURS_PER_DAY, MAX_HOURS_PER_DAY, [7.255, 0.125]),
        isInteger: false,
      };
    case 'tariffPerKwh':
      return {
        belowMinimum: [-0.01],
        aboveMaximum: [100_000.01],
        zeroIsInvalid: false,
        tooManyDecimals: arbThousandths(0, MAX_TARIFF_PER_KWH, [1444.705, 0.005]),
        isInteger: false,
      };
    case 'daysPerPeriod':
      return { aboveMaximum: [billingPeriodDays + 1], zeroIsInvalid: true, isInteger: true };
    case 'quantity':
      return { aboveMaximum: [MAX_QUANTITY + 1], zeroIsInvalid: true, isInteger: true };
    case 'billingPeriodDays':
      return { aboveMaximum: [MAX_BILLING_PERIOD_DAYS + 1], zeroIsInvalid: true, isInteger: true };
  }
}

type CategoryArbitraries = Partial<Record<InvalidValueCategory, fc.Arbitrary<unknown>>>;

function numericCategories(spec: NumericInvalidSpec): CategoryArbitraries {
  const categories: CategoryArbitraries = {
    notANumber: fc.constant(Number.NaN),
    positiveInfinity: fc.constant(Number.POSITIVE_INFINITY),
    negativeInfinity: fc.constant(Number.NEGATIVE_INFINITY),
    minusOne: fc.constant(-1),
    aboveMaximum: fc.constantFrom(...spec.aboveMaximum),
    numericString: arbNumericString,
    null: fc.constant(null),
    object: arbObject,
    whitespaceString: arbWhitespaceString,
  };
  if (spec.zeroIsInvalid) categories.zero = fc.constant(0);
  if (spec.belowMinimum !== undefined)
    categories.belowMinimum = fc.constantFrom(...spec.belowMinimum);
  if (spec.tooManyDecimals !== undefined) categories.tooManyDecimals = spec.tooManyDecimals;
  if (spec.isInteger) {
    categories.nonInteger = fc.oneof(
      fc.constantFrom(0.5, 1.5, 2.25),
      fc.integer({ min: 1, max: 365 }).map((whole) => whole + 0.5)
    );
  }
  return categories;
}

function textCategories(
  field: 'name' | 'category' | 'description' | 'currency' | 'isExampleTariff'
) {
  const notAString: CategoryArbitraries = {
    null: fc.constant(null),
    object: arbObject,
    number: fc.oneof(fc.integer(), fc.constant(Number.NaN)),
  };
  switch (field) {
    case 'name':
      return {
        ...notAString,
        emptyString: fc.constant(''),
        whitespaceString: arbWhitespaceString,
        tooLong: fc.string({
          unit: arbCodePoint.filter((c) => /\S/u.test(c)),
          minLength: MAX_NAME_LENGTH + 1,
          maxLength: MAX_NAME_LENGTH + 40,
        }),
      } satisfies CategoryArbitraries;
    case 'category':
      return {
        ...notAString,
        emptyString: fc.constant(''),
        notACategory: fc
          .oneof(
            fc.constantFrom('cooling', 'COOLING', 'Cooling ', 'Misc', 'Unknown'),
            fc.string({ unit: arbCodePoint, maxLength: 20 })
          )
          .filter((text) => !(APPLIANCE_CATEGORIES as readonly string[]).includes(text)),
      } satisfies CategoryArbitraries;
    case 'description':
      return {
        ...notAString,
        tooLong: fc.string({
          unit: arbCodePoint,
          minLength: MAX_DESCRIPTION_LENGTH + 1,
          maxLength: MAX_DESCRIPTION_LENGTH + 40,
        }),
      } satisfies CategoryArbitraries;
    case 'currency':
      return {
        ...notAString,
        wrongCurrency: fc
          .oneof(
            fc.constantFrom('', 'idr', 'USD', ' IDR', 'IDR '),
            fc.string({ unit: arbCodePoint, maxLength: 5 })
          )
          .filter((text) => text !== 'IDR'),
      } satisfies CategoryArbitraries;
    case 'isExampleTariff':
      return {
        notBoolean: fc.constantFrom<unknown>('true', 'false', '', 0, 1, null, {}, []),
      } satisfies CategoryArbitraries;
  }
}

/**
 * Every invalid-value category that exists for `field`, each as its own arbitrary, so tests can
 * assert that each category is producible (§13.3).
 */
export function invalidValueCategories(
  field: InvalidValueField,
  context: InvalidValueContext = {}
): CategoryArbitraries {
  const billingPeriodDays = context.billingPeriodDays ?? MAX_BILLING_PERIOD_DAYS;
  switch (field) {
    case 'powerWatts':
    case 'hoursPerDay':
    case 'daysPerPeriod':
    case 'quantity':
    case 'tariffPerKwh':
    case 'billingPeriodDays':
      return numericCategories(numericSpec(field, billingPeriodDays));
    default:
      return textCategories(field);
  }
}

/** A value that the validator for `field` must reject. */
export function arbInvalidValue(
  field: InvalidValueField,
  context: InvalidValueContext = {}
): fc.Arbitrary<unknown> {
  return fc.oneof(...Object.values(invalidValueCategories(field, context)));
}

// ---------------------------------------------------------------------------------------------
// Decimal text (6.11)
// ---------------------------------------------------------------------------------------------

const arbSeparator: fc.Arbitrary<string> = fc.constantFrom('.', ',');
const arbOuterWhitespace: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(' ', '\t', '\n', '\u00a0'), { maxLength: 3 })
  .map((characters) => characters.join(''));

/** Valid Decimal_Text: `.` or `,`, 1–2 fraction digits or none, leading zeros, outer whitespace. */
export const arbValidDecimalText: fc.Arbitrary<string> = fc
  .tuple(
    fc.integer({ min: 0, max: 10_000_000 }),
    fc.integer({ min: 0, max: 3 }),
    fc.constantFrom<0 | 1 | 2>(0, 1, 2),
    fc.integer({ min: 0, max: 99 }),
    arbSeparator,
    arbOuterWhitespace,
    arbOuterWhitespace
  )
  .map(([whole, zeros, fractionDigits, fractionValue, separator, before, after]) => {
    const fraction =
      fractionDigits === 0
        ? ''
        : separator + String(fractionValue).padStart(2, '0').slice(0, fractionDigits);
    return `${before}${'0'.repeat(zeros)}${String(whole)}${fraction}${after}`;
  });

export type DecimalTextMutation =
  | 'empty'
  | 'sign'
  | 'exponent'
  | 'internalSpace'
  | 'extraSeparator'
  | 'leadingSeparator'
  | 'trailingSeparator'
  | 'letters'
  | 'grouped'
  | 'manyFractionDigits';

/** Each kind of invalid or ambiguous text of 6.11, as its own arbitrary. */
export const decimalTextMutations: Readonly<Record<DecimalTextMutation, fc.Arbitrary<string>>> = {
  empty: arbOuterWhitespace,
  sign: fc
    .tuple(fc.constantFrom('+', '-'), fc.integer({ min: 0, max: 99_999 }), arbSeparator)
    .map(([sign, whole, separator]) => `${sign}${String(whole)}${separator}5`),
  exponent: fc
    .tuple(
      fc.integer({ min: 1, max: 99 }),
      fc.constantFrom('e', 'E'),
      fc.integer({ min: -9, max: 9 })
    )
    .map(([mantissa, marker, exponent]) => `${String(mantissa)}${marker}${String(exponent)}`),
  internalSpace: fc
    .tuple(
      fc.integer({ min: 1, max: 999 }),
      fc.integer({ min: 1, max: 999 }),
      fc.constantFrom(' ', '\u00a0', '\t')
    )
    .map(([left, right, space]) => `${String(left)}${space}${String(right)}`),
  extraSeparator: fc
    .tuple(
      fc.integer({ min: 1, max: 99 }),
      arbSeparator,
      arbSeparator,
      fc.integer({ min: 1, max: 99 })
    )
    .map(([left, first, second, right]) => `${String(left)}${first}${second}${String(right)}`),
  leadingSeparator: fc
    .tuple(arbSeparator, fc.integer({ min: 1, max: 99 }))
    .map(([separator, digits]) => `${separator}${String(digits)}`),
  trailingSeparator: fc
    .tuple(fc.integer({ min: 1, max: 99_999 }), arbSeparator)
    .map(([whole, separator]) => `${String(whole)}${separator}`),
  letters: fc
    .tuple(fc.integer({ min: 0, max: 999 }), fc.constantFrom('a', 'x', 'kWh', 'abc'), fc.boolean())
    .map(([digits, letters, isPrefix]) =>
      isPrefix ? `${letters}${String(digits)}` : `${String(digits)}${letters}`
    ),
  // Matches ^[1-9][0-9]{0,2}[.,][0-9]{3}$, the ambiguous grouped form (D-16).
  grouped: fc
    .tuple(fc.integer({ min: 1, max: 999 }), arbSeparator, fc.integer({ min: 0, max: 999 }))
    .map(
      ([whole, separator, group]) => `${String(whole)}${separator}${String(group).padStart(3, '0')}`
    ),
  manyFractionDigits: fc
    .tuple(
      fc.integer({ min: 0, max: 9_999 }),
      arbSeparator,
      fc.integer({ min: 4, max: 8 }),
      fc.integer({ min: 1, max: 9 })
    )
    .map(
      ([whole, separator, digitCount, digit]) =>
        `${String(whole)}${separator}${String(digit).repeat(digitCount)}`
    ),
};

/** Valid Decimal_Text and every mutation of 6.11. */
export const arbDecimalText: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: arbValidDecimalText },
  ...Object.values(decimalTextMutations).map((arbitrary) => ({ weight: 1, arbitrary }))
);

// ---------------------------------------------------------------------------------------------
// Simulator commands (Property 23)
// ---------------------------------------------------------------------------------------------

export type SimulatorNumericField = 'hoursPerDay' | 'daysPerPeriod' | 'quantity';

/** Plain-data description of one Simulator action; adapters turn it into a reducer action. */
export type SimulatorCommandSpec =
  | {
      readonly kind: 'setValue';
      readonly applianceId: string;
      readonly field: SimulatorNumericField;
      readonly value: number;
    }
  | {
      readonly kind: 'setInvalidValue';
      readonly applianceId: string;
      readonly field: SimulatorNumericField;
      readonly raw: string;
    }
  | { readonly kind: 'toggleInclude'; readonly applianceId: string }
  | { readonly kind: 'reset' }
  | { readonly kind: 'saveAsNew'; readonly name: string }
  | { readonly kind: 'update' }
  /** `scenarioIndex` is taken modulo the number of saved Scenarios when the command runs. */
  | { readonly kind: 'openScenario'; readonly scenarioIndex: number }
  | { readonly kind: 'leave' };

const arbNumericField: fc.Arbitrary<SimulatorNumericField> = fc.constantFrom(
  'hoursPerDay',
  'daysPerPeriod',
  'quantity'
);

function arbNumericValue(
  field: SimulatorNumericField,
  billingPeriodDays: number
): fc.Arbitrary<number> {
  switch (field) {
    case 'hoursPerDay':
      return arbHoursPerDay;
    case 'daysPerPeriod':
      return arbDaysPerPeriod(billingPeriodDays);
    case 'quantity':
      return arbQuantity;
  }
}

/**
 * One Simulator command over the given Appliances. Commands that name an Appliance are only
 * generated when `appliances` is not empty.
 */
export function arbSimulatorCommandSpec(
  appliances: readonly Appliance[],
  billingPeriodDays: number = largestDays(appliances)
): fc.Arbitrary<SimulatorCommandSpec> {
  const withoutAppliance: fc.Arbitrary<SimulatorCommandSpec>[] = [
    fc.constant({ kind: 'reset' }),
    arbName.map((name) => ({ kind: 'saveAsNew', name })),
    fc.constant({ kind: 'update' }),
    fc
      .integer({ min: 0, max: MAX_SCENARIOS - 1 })
      .map((scenarioIndex) => ({ kind: 'openScenario', scenarioIndex })),
    fc.constant({ kind: 'leave' }),
  ];
  if (appliances.length === 0) return fc.oneof(...withoutAppliance);
  const arbApplianceId = fc.constantFrom(...appliances.map((appliance) => appliance.id));
  const withAppliance: fc.Arbitrary<SimulatorCommandSpec>[] = [
    fc.tuple(arbApplianceId, arbNumericField).chain(([applianceId, field]) =>
      arbNumericValue(field, billingPeriodDays).map((value) => ({
        kind: 'setValue',
        applianceId,
        field,
        value,
      }))
    ),
    fc
      .tuple(arbApplianceId, arbNumericField, decimalTextMutationText)
      .map(([applianceId, field, raw]) => ({ kind: 'setInvalidValue', applianceId, field, raw })),
    arbApplianceId.map((applianceId) => ({ kind: 'toggleInclude', applianceId })),
  ];
  return fc.oneof(...withAppliance, ...withoutAppliance);
}

/** Text a user could type into an override input that must be rejected. */
const decimalTextMutationText: fc.Arbitrary<string> = fc.oneof(
  decimalTextMutations.sign,
  decimalTextMutations.letters,
  decimalTextMutations.exponent,
  decimalTextMutations.extraSeparator,
  decimalTextMutations.manyFractionDigits
);

/** How a command acts on the model and on the system under test. */
export interface SimulatorCommandHandler<Model extends object, Real> {
  check?(spec: SimulatorCommandSpec, model: Readonly<Model>): boolean;
  run(spec: SimulatorCommandSpec, model: Model, real: Real): void;
}

class SimulatorCommand<Model extends object, Real> implements fc.Command<Model, Real> {
  constructor(
    private readonly spec: SimulatorCommandSpec,
    private readonly handler: SimulatorCommandHandler<Model, Real>
  ) {}

  check(model: Readonly<Model>): boolean {
    return this.handler.check?.(this.spec, model) ?? true;
  }

  run(model: Model, real: Real): void {
    this.handler.run(this.spec, model, real);
  }

  toString(): string {
    return JSON.stringify(this.spec);
  }
}

/**
 * Command sequence for `fc.modelRun` (§13.3: `fc.commands` over set value, set invalid value,
 * toggle include, reset, save as new, update, open scenario, leave simulator).
 */
export function arbSimulatorCommand<Model extends object, Real>(
  appliances: readonly Appliance[],
  handler: SimulatorCommandHandler<Model, Real>,
  settings: fc.CommandsContraints = {},
  billingPeriodDays: number = largestDays(appliances)
): fc.Arbitrary<Iterable<fc.Command<Model, Real>>> {
  return fc.commands(
    [
      arbSimulatorCommandSpec(appliances, billingPeriodDays).map(
        (spec): fc.Command<Model, Real> => new SimulatorCommand(spec, handler)
      ),
    ],
    settings
  );
}
