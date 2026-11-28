/**
 * Example-based boundary tests of the validators (Task 10.2).
 *
 * Covers requirements 37.3 (the 7-value table for six numeric fields), 37.7 (paired boundary
 * tests incl. the D-15 pairs), 8.10 (valid Settings), 26.3 (Demo_Data passes the validators),
 * 6.17 (messages name the field and the limit) and 17.2 (Scenario name and description limits).
 * Property tests belong to Task 10.3 and are not written here.
 *
 * Limits in messages use the id-ID style of `formatLimitValue`: `0,1`, `50.000`, `Rp100.000`.
 */
import { describe, expect, it } from 'vitest';
import {
  validateAppliance,
  validateApplianceDraft,
  validateOverride,
  validateOverrideInput,
  validateScenarioMeta,
  validateScenarioMetaDraft,
  validateSettings,
  validateSettingsDraft,
} from '@/domain/validation';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Appliance, ApplianceDraft } from '@/domain/models/appliance';
import type { ElectricitySettings, SettingsDraft } from '@/domain/models/settings';
import type { ValidationResult } from '@/domain/models/validation-result';

type NumericField =
  | 'powerWatts'
  | 'hoursPerDay'
  | 'daysPerPeriod'
  | 'quantity'
  | 'tariffPerKwh'
  | 'billingPeriodDays';

const BILLING = { billingPeriodDays: 30 } as const;

const VALID_APPLIANCE: Appliance = {
  id: 'a-1',
  name: 'AC',
  category: 'Cooling',
  powerWatts: 500,
  hoursPerDay: 8,
  daysPerPeriod: 30,
  quantity: 1,
};

const VALID_SETTINGS: ElectricitySettings = {
  tariffPerKwh: 1500,
  currency: 'IDR',
  billingPeriodDays: 30,
  isExampleTariff: false,
};

const VALID_APPLIANCE_DRAFT: ApplianceDraft = {
  name: 'AC',
  category: 'Cooling',
  powerWatts: '500',
  hoursPerDay: '8',
  daysPerPeriod: '30',
  quantity: '1',
  description: '',
};

const VALID_SETTINGS_DRAFT: SettingsDraft = {
  tariffPerKwh: '1500',
  currency: 'IDR',
  billingPeriodDays: '30',
};

/** Value-layer validation of one field of an otherwise valid Appliance or Settings object. */
function validateValue(
  field: NumericField,
  value: unknown,
  billingPeriodDays: number = BILLING.billingPeriodDays
): ValidationResult<unknown> {
  if (field === 'tariffPerKwh' || field === 'billingPeriodDays') {
    return validateSettings({ ...VALID_SETTINGS, [field]: value });
  }
  return validateAppliance({ ...VALID_APPLIANCE, [field]: value }, { billingPeriodDays });
}

/** Draft-layer validation of one field of an otherwise valid form. */
function validateText(
  field: NumericField,
  text: string,
  billingPeriodDays: number = BILLING.billingPeriodDays
): ValidationResult<unknown> {
  if (field === 'tariffPerKwh' || field === 'billingPeriodDays') {
    return validateSettingsDraft({ ...VALID_SETTINGS_DRAFT, [field]: text });
  }
  return validateApplianceDraft({ ...VALID_APPLIANCE_DRAFT, [field]: text }, { billingPeriodDays });
}

/** Narrows a result to the valid case and returns its value. */
function validValue<T>(result: ValidationResult<T>): T {
  if (!result.isValid) {
    throw new Error(`Expected a valid result, got errors ${JSON.stringify(result.errors)}`);
  }
  return result.value;
}

/** Asserts exactly one error, keyed to `field`, with the exact `message`, and the failure shape. */
function expectSingleError(
  result: ValidationResult<unknown>,
  field: string,
  message: string
): void {
  expect(result.isValid).toBe(false);
  expect(Object.keys(result).sort()).toEqual(['errors', 'isValid']);
  expect(result.errors).toEqual({ [field]: message });
}

/** Asserts a valid result with the success shape `{ isValid, value, errors: {} }`. */
function expectAccepted(result: ValidationResult<unknown>): void {
  expect(result.isValid).toBe(true);
  expect(Object.keys(result).sort()).toEqual(['errors', 'isValid', 'value']);
  expect(result.errors).toEqual({});
}

interface FieldSpec {
  readonly field: NumericField;
  /** Label used by `parseDecimalInput` for the draft layer. */
  readonly label: string;
  /** Message for 0 and -1 (value layer) and for "0" (draft layer); `null` means 0 is valid. */
  readonly belowMinMessage: string;
  /** Message for NaN, +-Infinity, empty and non-numeric strings at the value layer. */
  readonly notNumberMessage: string;
  readonly zeroIsValid: boolean;
}

const FIELD_SPECS: readonly FieldSpec[] = [
  {
    field: 'powerWatts',
    label: 'Power (W)',
    belowMinMessage: 'Power must be at least 0,1 W.',
    notNumberMessage: 'Power must be a number from 0,1 to 50.000 W.',
    zeroIsValid: false,
  },
  {
    field: 'hoursPerDay',
    label: 'Hours per day',
    belowMinMessage: 'Hours per day must be at least 0,01.',
    notNumberMessage: 'Hours per day must be a number from 0,01 to 24.',
    zeroIsValid: false,
  },
  {
    field: 'daysPerPeriod',
    label: 'Days per period',
    belowMinMessage: 'Days per period must be a whole number from 1 to 30 (your billing period).',
    notNumberMessage: 'Days per period must be a whole number from 1 to 30 (your billing period).',
    zeroIsValid: false,
  },
  {
    field: 'quantity',
    label: 'Quantity',
    belowMinMessage: 'Quantity must be a whole number from 1 to 100.',
    notNumberMessage: 'Quantity must be a whole number from 1 to 100.',
    zeroIsValid: false,
  },
  {
    field: 'tariffPerKwh',
    label: 'Tariff',
    belowMinMessage: 'Tariff must be 0 or more.',
    notNumberMessage: 'Tariff must be a number from 0 to Rp100.000 per kWh.',
    zeroIsValid: true,
  },
  {
    field: 'billingPeriodDays',
    label: 'Billing period',
    belowMinMessage: 'Billing period must be a whole number of days from 1 to 366.',
    notNumberMessage: 'Billing period must be a whole number of days from 1 to 366.',
    zeroIsValid: false,
  },
];

describe('Requirement 37.3: 0, -1, empty, non-numeric, NaN, Infinity, -Infinity per field', () => {
  describe.each(FIELD_SPECS)('$field', (spec) => {
    const { field, label, belowMinMessage, notNumberMessage, zeroIsValid } = spec;

    describe('value layer', () => {
      if (zeroIsValid) {
        it('accepts 0 (8.1) and stores plain 0', () => {
          const result = validateValue(field, 0);
          expectAccepted(result);
          expect(
            validValue(validateSettings({ ...VALID_SETTINGS, tariffPerKwh: 0 })).tariffPerKwh
          ).toBe(0);
        });
        it('accepts -0 and stores +0 (8.7)', () => {
          const value = validValue(validateSettings({ ...VALID_SETTINGS, tariffPerKwh: -0 }));
          expect(Object.is(value.tariffPerKwh, 0)).toBe(true);
        });
      } else {
        it('rejects 0 with one error naming the field and its limit', () => {
          expectSingleError(validateValue(field, 0), field, belowMinMessage);
        });
      }

      it('rejects -1 with one error naming the field and its limit', () => {
        expectSingleError(validateValue(field, -1), field, belowMinMessage);
      });

      it.each([
        ['empty text', ''],
        ['a non-numeric string', 'abc'],
        ['NaN', Number.NaN],
        ['Infinity', Number.POSITIVE_INFINITY],
        ['-Infinity', Number.NEGATIVE_INFINITY],
      ])('rejects %s with one error naming the field and its limit', (_name, value) => {
        expectSingleError(validateValue(field, value), field, notNumberMessage);
      });

      it.each([
        ['500', '500'],
        ['0.5', '0.5'],
        ['1', '1'],
      ])('rejects the numeric string "%s" as a type error (no coercion)', (_name, value) => {
        expectSingleError(validateValue(field, value), field, notNumberMessage);
      });
    });

    describe('draft layer', () => {
      if (zeroIsValid) {
        it('accepts the text "0" (8.1)', () => {
          expectAccepted(validateText(field, '0'));
          expect(
            validValue(validateSettingsDraft({ ...VALID_SETTINGS_DRAFT, tariffPerKwh: '0' }))
              .tariffPerKwh
          ).toBe(0);
        });
      } else {
        it('rejects the text "0" with the limit message', () => {
          expectSingleError(validateText(field, '0'), field, belowMinMessage);
        });
      }

      it('rejects empty text as required', () => {
        expectSingleError(validateText(field, ''), field, `${label} is required.`);
      });

      it('rejects whitespace-only text as required', () => {
        expectSingleError(validateText(field, ' \u00A0 '), field, `${label} is required.`);
      });

      it.each(['-1', 'abc', 'NaN', 'Infinity', '-Infinity'])(
        'rejects the text "%s" as not a number',
        (text) => {
          expectSingleError(
            validateText(field, text),
            field,
            `${label} must be a number, for example 7,5 or 7.5.`
          );
        }
      );

      it('rejects about 400 digits with exactly one message (parses to Infinity)', () => {
        expectSingleError(validateText(field, '9'.repeat(400)), field, notNumberMessage);
      });
    });
  });
});

const POWER_MAX = 'Power can be at most 50.000 W.';
const POWER_MIN = 'Power must be at least 0,1 W.';
const POWER_DECIMALS = 'Power can have at most 2 decimal places.';
const HOURS_MAX = 'Hours per day can be at most 24.';
const HOURS_MIN = 'Hours per day must be at least 0,01.';
const HOURS_DECIMALS = 'Hours per day can have at most 2 decimal places.';
const TARIFF_MIN = 'Tariff must be 0 or more.';
const TARIFF_MAX = 'Tariff can be at most Rp100.000 per kWh.';
const TARIFF_DECIMALS = 'Tariff can have at most 2 decimal places.';
const QUANTITY_MESSAGE = 'Quantity must be a whole number from 1 to 100.';
const BILLING_MESSAGE = 'Billing period must be a whole number of days from 1 to 366.';

function daysMessage(billingPeriodDays: number): string {
  return `Days per period must be a whole number from 1 to ${billingPeriodDays} (your billing period).`;
}

function ambiguousMessage(label: string): string {
  return `${label} is ambiguous. Enter the number without a thousands separator: 1500 for one thousand five hundred, or 1,5 for one and a half.`;
}

/** `expected` is `null` when the value must be accepted, otherwise the exact single message. */
interface BoundaryCase {
  readonly field: NumericField;
  readonly input: number | string;
  readonly expected: string | null;
}

function checkBoundary(
  run: (field: NumericField, input: number | string) => ValidationResult<unknown>,
  { field, input, expected }: BoundaryCase
): void {
  const result = run(field, input);
  if (expected === null) {
    expectAccepted(result);
  } else {
    expectSingleError(result, field, expected);
  }
}

const VALUE_BOUNDARIES: readonly BoundaryCase[] = [
  // 37.7 / 6.5: powerWatts upper bound.
  { field: 'powerWatts', input: 50_000, expected: null },
  { field: 'powerWatts', input: 50_000.01, expected: POWER_MAX },
  // 37.7 / D-15: powerWatts lower bound.
  { field: 'powerWatts', input: 0.1, expected: null },
  { field: 'powerWatts', input: 0.09, expected: POWER_MIN },
  // 37.7 / D-15: powerWatts decimal places.
  { field: 'powerWatts', input: 12.34, expected: null },
  { field: 'powerWatts', input: 12.345, expected: POWER_DECIMALS },
  // 37.7 / 6.6: hoursPerDay upper bound.
  { field: 'hoursPerDay', input: 24, expected: null },
  { field: 'hoursPerDay', input: 24.01, expected: HOURS_MAX },
  // 37.7 / D-15: hoursPerDay lower bound.
  { field: 'hoursPerDay', input: 0.01, expected: null },
  { field: 'hoursPerDay', input: 0.009, expected: HOURS_MIN },
  // 37.7 / D-15: hoursPerDay decimal places.
  { field: 'hoursPerDay', input: 7.25, expected: null },
  { field: 'hoursPerDay', input: 7.255, expected: HOURS_DECIMALS },
  // 37.7 / 6.9: quantity.
  { field: 'quantity', input: 1, expected: null },
  { field: 'quantity', input: 100, expected: null },
  { field: 'quantity', input: 0, expected: QUANTITY_MESSAGE },
  { field: 'quantity', input: 101, expected: QUANTITY_MESSAGE },
  { field: 'quantity', input: 1.5, expected: QUANTITY_MESSAGE },
  // 37.7 / 8.2 / D-15: tariffPerKwh.
  { field: 'tariffPerKwh', input: 100_000, expected: null },
  { field: 'tariffPerKwh', input: 100_000.01, expected: TARIFF_MAX },
  { field: 'tariffPerKwh', input: 0, expected: null },
  { field: 'tariffPerKwh', input: -0.01, expected: TARIFF_MIN },
  { field: 'tariffPerKwh', input: 0.01, expected: null },
  { field: 'tariffPerKwh', input: 1444.7, expected: null },
  { field: 'tariffPerKwh', input: 1444.705, expected: TARIFF_DECIMALS },
  // 37.7 / 8.4: billingPeriodDays.
  { field: 'billingPeriodDays', input: 1, expected: null },
  { field: 'billingPeriodDays', input: 366, expected: null },
  { field: 'billingPeriodDays', input: 0, expected: BILLING_MESSAGE },
  { field: 'billingPeriodDays', input: 367, expected: BILLING_MESSAGE },
  { field: 'billingPeriodDays', input: 1.5, expected: BILLING_MESSAGE },
  // 37.7 / 6.7: daysPerPeriod with billingPeriodDays 30 (other periods are tested below).
  { field: 'daysPerPeriod', input: 1, expected: null },
  { field: 'daysPerPeriod', input: 30, expected: null },
  { field: 'daysPerPeriod', input: 0, expected: daysMessage(30) },
  { field: 'daysPerPeriod', input: 31, expected: daysMessage(30) },
  { field: 'daysPerPeriod', input: 1.5, expected: daysMessage(30) },
  // Largest and smallest values and the exponent form of String(value) (design §10.4).
  { field: 'powerWatts', input: Number.MAX_VALUE, expected: POWER_MAX },
  { field: 'hoursPerDay', input: 1e21, expected: HOURS_MAX },
  { field: 'tariffPerKwh', input: 1e-7, expected: TARIFF_DECIMALS },
  { field: 'tariffPerKwh', input: Number.MIN_VALUE, expected: TARIFF_DECIMALS },
  { field: 'tariffPerKwh', input: Number.EPSILON, expected: TARIFF_DECIMALS },
  { field: 'tariffPerKwh', input: 0.1 + 0.2, expected: TARIFF_DECIMALS },
  { field: 'tariffPerKwh', input: 1e21, expected: TARIFF_MAX },
  { field: 'quantity', input: Number.MAX_SAFE_INTEGER, expected: QUANTITY_MESSAGE },
  { field: 'quantity', input: 2 ** 53, expected: QUANTITY_MESSAGE },
  { field: 'daysPerPeriod', input: Number.MAX_SAFE_INTEGER, expected: daysMessage(30) },
  { field: 'billingPeriodDays', input: Number.MAX_SAFE_INTEGER, expected: BILLING_MESSAGE },
  { field: 'billingPeriodDays', input: Number.MAX_VALUE, expected: BILLING_MESSAGE },
];

const DRAFT_BOUNDARIES: readonly BoundaryCase[] = [
  { field: 'powerWatts', input: '50000', expected: null },
  { field: 'powerWatts', input: '50000,01', expected: POWER_MAX },
  { field: 'powerWatts', input: '50000.01', expected: POWER_MAX },
  { field: 'powerWatts', input: '0,1', expected: null },
  { field: 'powerWatts', input: '0.1', expected: null },
  { field: 'powerWatts', input: '0,09', expected: POWER_MIN },
  { field: 'powerWatts', input: '12,34', expected: null },
  // "12,345" matches the ambiguous-number rule of 6.11 step 3 before the decimal-place rule.
  { field: 'powerWatts', input: '12,345', expected: ambiguousMessage('Power (W)') },
  {
    field: 'powerWatts',
    input: '1234,567',
    expected: 'Power (W) can have at most 2 decimal places.',
  },
  { field: 'hoursPerDay', input: '24', expected: null },
  { field: 'hoursPerDay', input: '24,01', expected: HOURS_MAX },
  { field: 'hoursPerDay', input: '0,01', expected: null },
  {
    field: 'hoursPerDay',
    input: '0,009',
    expected: 'Hours per day can have at most 2 decimal places.',
  },
  { field: 'hoursPerDay', input: '7,25', expected: null },
  { field: 'hoursPerDay', input: '7,255', expected: ambiguousMessage('Hours per day') },
  { field: 'quantity', input: '1', expected: null },
  { field: 'quantity', input: '100', expected: null },
  { field: 'quantity', input: '0', expected: QUANTITY_MESSAGE },
  { field: 'quantity', input: '101', expected: QUANTITY_MESSAGE },
  { field: 'quantity', input: '1,5', expected: 'Quantity must be a whole number.' },
  { field: 'quantity', input: '1.5', expected: 'Quantity must be a whole number.' },
  { field: 'tariffPerKwh', input: '100000', expected: null },
  { field: 'tariffPerKwh', input: '100000,01', expected: TARIFF_MAX },
  { field: 'tariffPerKwh', input: '0', expected: null },
  {
    field: 'tariffPerKwh',
    input: '-0,01',
    expected: 'Tariff must be a number, for example 7,5 or 7.5.',
  },
  { field: 'tariffPerKwh', input: '0,01', expected: null },
  { field: 'tariffPerKwh', input: '1444,7', expected: null },
  { field: 'tariffPerKwh', input: '1444,705', expected: TARIFF_DECIMALS },
  { field: 'tariffPerKwh', input: '1444.705', expected: TARIFF_DECIMALS },
  { field: 'billingPeriodDays', input: '1', expected: null },
  { field: 'billingPeriodDays', input: '366', expected: null },
  { field: 'billingPeriodDays', input: '0', expected: BILLING_MESSAGE },
  { field: 'billingPeriodDays', input: '367', expected: BILLING_MESSAGE },
  { field: 'billingPeriodDays', input: '1,5', expected: 'Billing period must be a whole number.' },
  { field: 'daysPerPeriod', input: '1', expected: null },
  { field: 'daysPerPeriod', input: '30', expected: null },
  { field: 'daysPerPeriod', input: '0', expected: daysMessage(30) },
  { field: 'daysPerPeriod', input: '31', expected: daysMessage(30) },
  { field: 'daysPerPeriod', input: '1,5', expected: 'Days per period must be a whole number.' },
];

describe('Requirement 37.7: paired numeric boundaries', () => {
  describe('value layer (numbers)', () => {
    it.each(VALUE_BOUNDARIES.map((row) => [row.field, String(row.input), row] as const))(
      '%s = %s',
      (_field, _input, row) => {
        checkBoundary((field, input) => validateValue(field, input), row);
      }
    );
  });

  describe('draft layer (text typed by the user)', () => {
    it.each(DRAFT_BOUNDARIES.map((row) => [row.field, String(row.input), row] as const))(
      '%s = "%s"',
      (_field, _input, row) => {
        checkBoundary((field, input) => validateText(field, String(input)), row);
      }
    );
  });

  describe('daysPerPeriod against billingPeriodDays (6.7, 37.7)', () => {
    it.each([1, 2, 30, 31, 365, 366])(
      'with billingPeriodDays %i: 1 and the period are accepted, 0 and period + 1 rejected',
      (period) => {
        expectAccepted(validateValue('daysPerPeriod', 1, period));
        expectAccepted(validateValue('daysPerPeriod', period, period));
        expectSingleError(
          validateValue('daysPerPeriod', 0, period),
          'daysPerPeriod',
          daysMessage(period)
        );
        expectSingleError(
          validateValue('daysPerPeriod', period + 1, period),
          'daysPerPeriod',
          daysMessage(period)
        );
        expectAccepted(validateText('daysPerPeriod', String(period), period));
        expectSingleError(
          validateText('daysPerPeriod', String(period + 1), period),
          'daysPerPeriod',
          daysMessage(period)
        );
      }
    );

    it('rejects every value when billingPeriodDays is not a usable number', () => {
      for (const period of [Number.NaN, 0, -1]) {
        const result = validateAppliance(VALID_APPLIANCE, { billingPeriodDays: period });
        expect(Object.keys(result.errors)).toEqual(['daysPerPeriod']);
      }
    });
  });
});

const NAME_MAX = 'Name can be at most 100 characters.';
const NAME_REQUIRED = 'Name is required.';
const DESCRIPTION_MAX = 'Description can be at most 500 characters.';
const SCENARIO_NAME_MAX = 'Scenario name can be at most 100 characters.';
const SCENARIO_NAME_REQUIRED = 'Scenario name is required.';
const SCENARIO_DESCRIPTION_MAX = 'Scenario description can be at most 500 characters.';
const SCENARIO_DESCRIPTION_TYPE = 'Scenario description must be text of at most 500 characters.';

/** One astral code point: two UTF-16 units, one code point. */
const ASTRAL = '\u{1F600}';

interface TextCase {
  readonly title: string;
  readonly text: string;
  readonly expected: string | null;
}

const NAME_CASES: readonly TextCase[] = [
  { title: '1 character', text: 'A', expected: null },
  { title: '100 characters', text: 'a'.repeat(100), expected: null },
  { title: '101 characters', text: 'a'.repeat(101), expected: NAME_MAX },
  { title: '100 astral code points (200 UTF-16 units)', text: ASTRAL.repeat(100), expected: null },
  { title: '101 astral code points', text: ASTRAL.repeat(101), expected: NAME_MAX },
  { title: 'empty text', text: '', expected: NAME_REQUIRED },
  { title: 'spaces only', text: '   ', expected: NAME_REQUIRED },
  { title: 'tab and newlines only', text: '\t\n\r', expected: NAME_REQUIRED },
  { title: 'U+00A0 only', text: '\u00A0\u00A0', expected: NAME_REQUIRED },
];

const DESCRIPTION_CASES: readonly TextCase[] = [
  { title: 'empty text', text: '', expected: null },
  { title: '500 characters', text: 'd'.repeat(500), expected: null },
  { title: '501 characters', text: 'd'.repeat(501), expected: DESCRIPTION_MAX },
  { title: '500 astral code points', text: ASTRAL.repeat(500), expected: null },
  { title: '501 astral code points', text: ASTRAL.repeat(501), expected: DESCRIPTION_MAX },
];

describe('Requirement 37.7 and 6.1, 6.2, 6.10: Appliance name and description', () => {
  it.each(NAME_CASES)('value layer name: $title', ({ text, expected }) => {
    const result = validateAppliance({ ...VALID_APPLIANCE, name: text }, BILLING);
    if (expected === null) {
      expectAccepted(result);
      expect(validValue(result).name).toBe(text);
    } else {
      expectSingleError(result, 'name', expected);
    }
  });

  it.each(NAME_CASES)('draft layer name: $title', ({ text, expected }) => {
    const result = validateApplianceDraft({ ...VALID_APPLIANCE_DRAFT, name: text }, BILLING);
    if (expected === null) {
      expectAccepted(result);
    } else {
      expectSingleError(result, 'name', expected);
    }
  });

  it.each(DESCRIPTION_CASES)('value layer description: $title', ({ text, expected }) => {
    const result = validateAppliance({ ...VALID_APPLIANCE, description: text }, BILLING);
    if (expected === null) {
      expect(validValue(result).description).toBe(text);
    } else {
      expectSingleError(result, 'description', expected);
    }
  });

  it.each(DESCRIPTION_CASES)('draft layer description: $title', ({ text, expected }) => {
    const result = validateApplianceDraft({ ...VALID_APPLIANCE_DRAFT, description: text }, BILLING);
    if (expected === null) {
      expectAccepted(result);
    } else {
      expectSingleError(result, 'description', expected);
    }
  });

  it('value layer accepts a missing description and leaves the key out', () => {
    const value = validValue(validateAppliance(VALID_APPLIANCE, BILLING));
    expect(value).toEqual(VALID_APPLIANCE);
    expect(Object.keys(value).sort()).toEqual([
      'category',
      'daysPerPeriod',
      'hoursPerDay',
      'id',
      'name',
      'powerWatts',
      'quantity',
    ]);
  });

  it('value layer rejects a non-string description with the type message', () => {
    expectSingleError(
      validateAppliance({ ...VALID_APPLIANCE, description: 5 }, BILLING),
      'description',
      'Description must be text of at most 500 characters.'
    );
  });

  it('value layer does not trim; draft layer trims name and description', () => {
    expect(validValue(validateAppliance({ ...VALID_APPLIANCE, name: ' AC ' }, BILLING)).name).toBe(
      ' AC '
    );
    const value = validValue(
      validateApplianceDraft(
        { ...VALID_APPLIANCE_DRAFT, name: '  AC  ', description: '  note  ' },
        BILLING
      )
    );
    expect(value.name).toBe('AC');
    expect(value.description).toBe('note');
  });

  it('draft layer drops a blank description and yields fields without an id', () => {
    const value = validValue(
      validateApplianceDraft({ ...VALID_APPLIANCE_DRAFT, description: ' \u00A0 ' }, BILLING)
    );
    expect(Object.keys(value).sort()).toEqual([
      'category',
      'daysPerPeriod',
      'hoursPerDay',
      'name',
      'powerWatts',
      'quantity',
    ]);
    expect(value).toEqual({
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    });
  });

  it('draft layer measures the trimmed name, so padding does not count toward 100', () => {
    const padded = ` ${'a'.repeat(100)} `;
    expectAccepted(validateApplianceDraft({ ...VALID_APPLIANCE_DRAFT, name: padded }, BILLING));
  });

  it('rejects an unknown or differently cased category and a forbidden id', () => {
    for (const category of ['cooling', 'Heating', '', 5]) {
      expectSingleError(
        validateAppliance({ ...VALID_APPLIANCE, category }, BILLING),
        'category',
        'Choose a category.'
      );
    }
    expectSingleError(
      validateApplianceDraft({ ...VALID_APPLIANCE_DRAFT, category: 'cooling' }, BILLING),
      'category',
      'Choose a category.'
    );
    for (const id of ['', '__proto__', 'a b', 5]) {
      expectSingleError(
        validateAppliance({ ...VALID_APPLIANCE, id }, BILLING),
        'id',
        'Id must be 1 to 100 letters, digits, hyphens or underscores.'
      );
    }
  });

  it('reports one message for each failing field and none for passing fields (6.16)', () => {
    const result = validateAppliance(
      { ...VALID_APPLIANCE, name: '', powerWatts: 0, quantity: 101, description: 'd'.repeat(501) },
      BILLING
    );
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual({
      name: NAME_REQUIRED,
      powerWatts: POWER_MIN,
      quantity: QUANTITY_MESSAGE,
      description: DESCRIPTION_MAX,
    });
    const draft = validateApplianceDraft(
      {
        ...VALID_APPLIANCE_DRAFT,
        name: ' ',
        powerWatts: 'x',
        hoursPerDay: '',
        daysPerPeriod: '1,5',
        quantity: '0',
      },
      BILLING
    );
    expect(Object.keys(draft.errors).sort()).toEqual([
      'daysPerPeriod',
      'hoursPerDay',
      'name',
      'powerWatts',
      'quantity',
    ]);
  });
});

describe('Requirement 17.2 and 37.7: Scenario name and description', () => {
  it.each(NAME_CASES)('value layer name: $title', ({ text, expected }) => {
    const result = validateScenarioMeta({ name: text, description: '' });
    if (expected === null) {
      expectAccepted(result);
      expect(validValue(result)).toEqual({ name: text, description: '' });
    } else {
      expectSingleError(
        result,
        'name',
        expected === NAME_MAX ? SCENARIO_NAME_MAX : SCENARIO_NAME_REQUIRED
      );
    }
  });

  it.each(NAME_CASES)('draft layer name: $title', ({ text, expected }) => {
    const result = validateScenarioMetaDraft({ name: text, description: '' });
    if (expected === null) {
      expectAccepted(result);
    } else {
      expectSingleError(
        result,
        'name',
        expected === NAME_MAX ? SCENARIO_NAME_MAX : SCENARIO_NAME_REQUIRED
      );
    }
  });

  it.each(DESCRIPTION_CASES)('value layer description: $title', ({ text, expected }) => {
    const result = validateScenarioMeta({ name: 'Eco', description: text });
    if (expected === null) {
      expect(validValue(result)).toEqual({ name: 'Eco', description: text });
    } else {
      expectSingleError(result, 'description', SCENARIO_DESCRIPTION_MAX);
    }
  });

  it.each(DESCRIPTION_CASES)('draft layer description: $title', ({ text, expected }) => {
    const result = validateScenarioMetaDraft({ name: 'Eco', description: text });
    if (expected === null) {
      expectAccepted(result);
    } else {
      expectSingleError(result, 'description', SCENARIO_DESCRIPTION_MAX);
    }
  });

  it('value layer rejects a missing or non-string description, the draft layer yields ""', () => {
    expectSingleError(
      validateScenarioMeta({ name: 'Eco' }),
      'description',
      SCENARIO_DESCRIPTION_TYPE
    );
    expectSingleError(
      validateScenarioMeta({ name: 'Eco', description: 5 }),
      'description',
      SCENARIO_DESCRIPTION_TYPE
    );
    expect(validValue(validateScenarioMetaDraft({ name: ' Eco ', description: '   ' }))).toEqual({
      name: 'Eco',
      description: '',
    });
  });

  it('reports both fields in one result', () => {
    const result = validateScenarioMeta({ name: '', description: 'd'.repeat(501) });
    expect(result.errors).toEqual({
      name: SCENARIO_NAME_REQUIRED,
      description: SCENARIO_DESCRIPTION_MAX,
    });
  });
});

describe('Requirement 8.10 and 8.1-8.4, 8.8, 8.11: Settings', () => {
  const tariffs = [0, 0.01, 100_000] as const;
  const periods = [1, 366] as const;
  const flags = [true, false] as const;

  const acceptedCombinations = tariffs.flatMap((tariffPerKwh) =>
    periods.flatMap((billingPeriodDays) =>
      flags.map((isExampleTariff) => ({
        tariffPerKwh,
        currency: 'IDR' as const,
        billingPeriodDays,
        isExampleTariff,
      }))
    )
  );

  it.each(acceptedCombinations)(
    'validateSettings accepts tariff $tariffPerKwh, period $billingPeriodDays, example $isExampleTariff',
    (settings) => {
      const result = validateSettings(settings);
      expectAccepted(result);
      expect(validValue(result)).toEqual(settings);
    }
  );

  it.each(acceptedCombinations)(
    'validateSettingsDraft accepts the text of tariff $tariffPerKwh, period $billingPeriodDays',
    ({ tariffPerKwh, billingPeriodDays }) => {
      const text = String(tariffPerKwh).replace('.', ',');
      const result = validateSettingsDraft({
        tariffPerKwh: text,
        currency: 'IDR',
        billingPeriodDays: String(billingPeriodDays),
      });
      expectAccepted(result);
      const value = validValue(result);
      expect(value).toEqual({ tariffPerKwh, currency: 'IDR', billingPeriodDays });
      expect(Object.keys(value).sort()).toEqual(['billingPeriodDays', 'currency', 'tariffPerKwh']);
    }
  );

  it.each([['USD'], ['idr'], [''], [' IDR'], ['IDR '], [null], [undefined], [360]])(
    'validateSettings rejects the currency %j',
    (currency) => {
      expectSingleError(
        validateSettings({ ...VALID_SETTINGS, currency }),
        'currency',
        'Currency must be IDR.'
      );
    }
  );

  it.each([['USD'], ['idr'], [''], [' IDR']])(
    'validateSettingsDraft rejects the currency text %j without trimming',
    (currency) => {
      expectSingleError(
        validateSettingsDraft({ ...VALID_SETTINGS_DRAFT, currency }),
        'currency',
        'Currency must be IDR.'
      );
    }
  );

  it.each([['true'], ['false'], [1], [0], [null], [undefined], [{}]])(
    'validateSettings rejects isExampleTariff %j',
    (isExampleTariff) => {
      expectSingleError(
        validateSettings({ ...VALID_SETTINGS, isExampleTariff }),
        'isExampleTariff',
        'Example tariff flag must be true or false.'
      );
    }
  );

  it('rejects a missing isExampleTariff key (8.11)', () => {
    expectSingleError(
      validateSettings({ tariffPerKwh: 1, currency: 'IDR', billingPeriodDays: 30 }),
      'isExampleTariff',
      'Example tariff flag must be true or false.'
    );
  });

  it('reports every invalid field in one result (8.8)', () => {
    const result = validateSettings({});
    expect(result.errors).toEqual({
      tariffPerKwh: 'Tariff must be a number from 0 to Rp100.000 per kWh.',
      currency: 'Currency must be IDR.',
      billingPeriodDays: BILLING_MESSAGE,
      isExampleTariff: 'Example tariff flag must be true or false.',
    });
    const draft = validateSettingsDraft({
      tariffPerKwh: '',
      currency: 'USD',
      billingPeriodDays: 'x',
    });
    expect(draft.errors).toEqual({
      tariffPerKwh: 'Tariff is required.',
      currency: 'Currency must be IDR.',
      billingPeriodDays: 'Billing period must be a number, for example 7,5 or 7.5.',
    });
  });
});

describe('Overrides: only four keys, same field rules (23.13, 23.15)', () => {
  const OVERRIDE_KEYS_MESSAGE = 'hoursPerDay, daysPerPeriod, quantity, isExcluded';

  it('accepts the empty object and returns a fresh empty object', () => {
    const input = {};
    const result = validateOverride(input, BILLING);
    expectAccepted(result);
    expect(validValue(result)).toEqual({});
    expect(validValue(result)).not.toBe(input);
  });

  it('accepts all four keys at their bounds', () => {
    for (const override of [
      { hoursPerDay: 0.01, daysPerPeriod: 1, quantity: 1, isExcluded: false },
      { hoursPerDay: 24, daysPerPeriod: 30, quantity: 100, isExcluded: true },
    ]) {
      expect(validValue(validateOverride(override, BILLING))).toEqual(override);
    }
  });

  it('treats a key whose value is undefined as absent', () => {
    expect(
      validValue(validateOverride({ hoursPerDay: undefined, isExcluded: undefined }, BILLING))
    ).toEqual({});
  });

  it.each([
    ['hoursPerDay', 24.01, HOURS_MAX],
    ['hoursPerDay', 0.009, HOURS_MIN],
    ['hoursPerDay', 7.255, HOURS_DECIMALS],
    ['hoursPerDay', 0, HOURS_MIN],
    ['daysPerPeriod', 31, daysMessage(30)],
    ['daysPerPeriod', 0, daysMessage(30)],
    ['daysPerPeriod', 1.5, daysMessage(30)],
    ['quantity', 101, QUANTITY_MESSAGE],
    ['quantity', 0, QUANTITY_MESSAGE],
    ['quantity', 1.5, QUANTITY_MESSAGE],
    ['isExcluded', 'true', 'Excluded flag must be true or false.'],
    ['isExcluded', 1, 'Excluded flag must be true or false.'],
    ['isExcluded', null, 'Excluded flag must be true or false.'],
  ])('rejects %s = %j', (field, value, message) => {
    expectSingleError(validateOverride({ [field]: value }, BILLING), field, message);
  });

  it.each([
    ['hoursPerDay', 'Hours per day must be a number from 0,01 to 24.'],
    ['daysPerPeriod', daysMessage(30)],
    ['quantity', QUANTITY_MESSAGE],
  ])('rejects NaN, Infinity, -Infinity and numeric strings nested in %s', (field, message) => {
    for (const value of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '8',
      '0.5',
    ]) {
      expectSingleError(validateOverride({ [field]: value }, BILLING), field, message);
    }
  });

  it('rejects daysPerPeriod above the options billing period and accepts it equal (6.7)', () => {
    expectAccepted(validateOverride({ daysPerPeriod: 31 }, { billingPeriodDays: 31 }));
    expectSingleError(
      validateOverride({ daysPerPeriod: 31 }, { billingPeriodDays: 30 }),
      'daysPerPeriod',
      daysMessage(30)
    );
  });

  it('rejects powerWatts and any other key, keyed by that key', () => {
    for (const key of ['powerWatts', 'name', 'category', 'description', 'id', 'unknown']) {
      expectSingleError(
        validateOverride({ [key]: 1 }, BILLING),
        key,
        `${key} cannot be overridden. Only these keys are allowed: ${OVERRIDE_KEYS_MESSAGE}.`
      );
    }
  });

  it('reports an unknown own key named __proto__ without touching the prototype', () => {
    const parsed: unknown = JSON.parse('{"__proto__":{"polluted":true},"quantity":2}');
    const result = validateOverride(parsed, BILLING);
    expect(result.isValid).toBe(false);
    expect(Object.keys(result.errors)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(result.errors)).toBe(Object.prototype);
  });

  it('reports every failing key in one result', () => {
    const result = validateOverride(
      { hoursPerDay: 25, daysPerPeriod: 0, quantity: 0, isExcluded: 'x', powerWatts: 5 },
      BILLING
    );
    expect(Object.keys(result.errors).sort()).toEqual([
      'daysPerPeriod',
      'hoursPerDay',
      'isExcluded',
      'powerWatts',
      'quantity',
    ]);
  });

  it.each([
    null,
    undefined,
    [],
    'x',
    1,
    true,
    [{}],
    new Map(),
    new Date(0),
    Object.create({ quantity: 1 }),
  ])('rejects the non-plain-object candidate %j with an override error', (candidate) => {
    expectSingleError(
      validateOverride(candidate, BILLING),
      'override',
      `Override must be an object with only these keys: ${OVERRIDE_KEYS_MESSAGE}.`
    );
  });

  it('accepts an Object.create(null) override', () => {
    const bare: unknown = Object.assign(Object.create(null), { quantity: 3 });
    expect(validValue(validateOverride(bare, BILLING))).toEqual({ quantity: 3 });
  });

  describe('validateOverrideInput (draft layer, 15.6)', () => {
    it.each([
      ['hoursPerDay', '24', null],
      ['hoursPerDay', '24,01', HOURS_MAX],
      ['hoursPerDay', '0,01', null],
      ['hoursPerDay', '0,009', 'Hours per day can have at most 2 decimal places.'],
      ['hoursPerDay', '', 'Hours per day is required.'],
      ['daysPerPeriod', '30', null],
      ['daysPerPeriod', '31', daysMessage(30)],
      ['daysPerPeriod', '0', daysMessage(30)],
      ['daysPerPeriod', '1,5', 'Days per period must be a whole number.'],
      ['quantity', '100', null],
      ['quantity', '101', QUANTITY_MESSAGE],
      ['quantity', 'abc', 'Quantity must be a number, for example 7,5 or 7.5.'],
    ] as const)('%s = "%s"', (field, raw, expected) => {
      const result = validateOverrideInput(field, raw, BILLING);
      if (expected === null) {
        expectAccepted(result);
        expect(validValue(result)).toBe(Number(raw.replace(',', '.')));
      } else {
        expectSingleError(result, field, expected);
      }
    });

    it('rejects about 400 digits with one message', () => {
      expectSingleError(
        validateOverrideInput('quantity', '9'.repeat(400), BILLING),
        'quantity',
        QUANTITY_MESSAGE
      );
    });
  });
});

describe('Requirement 26.3: Demo_Data passes the validators', () => {
  const billing = { billingPeriodDays: DEMO_DATA.settings.billingPeriodDays };

  it('holds exactly the three fixed-id Appliances of 26.3, in order', () => {
    expect(DEMO_DATA.appliances.map((appliance) => appliance.id)).toEqual([
      'demo-ac',
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(DEMO_DATA.appliances).toEqual([
      {
        id: 'demo-ac',
        name: 'AC',
        category: 'Cooling',
        powerWatts: 500,
        hoursPerDay: 8,
        daysPerPeriod: 30,
        quantity: 1,
      },
      {
        id: 'demo-laptop',
        name: 'Laptop',
        category: 'Computing',
        powerWatts: 65,
        hoursPerDay: 8,
        daysPerPeriod: 30,
        quantity: 1,
      },
      {
        id: 'demo-led-lamp',
        name: 'LED lamp',
        category: 'Lighting',
        powerWatts: 10,
        hoursPerDay: 10,
        daysPerPeriod: 30,
        quantity: 1,
      },
    ]);
  });

  it.each(DEMO_DATA.appliances.map((appliance) => [appliance.id, appliance] as const))(
    'validateAppliance accepts %s and returns the same values',
    (_id, appliance) => {
      const result = validateAppliance(appliance, billing);
      expectAccepted(result);
      expect(validValue(result)).toEqual(appliance);
    }
  );

  it.each(DEMO_DATA.appliances.map((appliance) => [appliance.id, appliance] as const))(
    'validateApplianceDraft accepts the text form of %s',
    (_id, appliance) => {
      const draft: ApplianceDraft = {
        name: appliance.name,
        category: appliance.category,
        powerWatts: String(appliance.powerWatts),
        hoursPerDay: String(appliance.hoursPerDay),
        daysPerPeriod: String(appliance.daysPerPeriod),
        quantity: String(appliance.quantity),
        description: appliance.description ?? '',
      };
      const { id: _omitted, ...fields } = appliance;
      expect(validValue(validateApplianceDraft(draft, billing))).toEqual(fields);
    }
  );

  it('validateSettings accepts the Demo_Data settings and returns the same values', () => {
    const result = validateSettings(DEMO_DATA.settings);
    expectAccepted(result);
    expect(validValue(result)).toEqual(DEMO_DATA.settings);
    expect(DEMO_DATA.settings).toEqual({
      tariffPerKwh: 1500,
      currency: 'IDR',
      billingPeriodDays: 30,
      isExampleTariff: true,
    });
  });

  it('has no Scenarios (26.3), so there is no Scenario to validate; any present one would pass', () => {
    expect(DEMO_DATA.scenarios).toEqual([]);
    expect(DEMO_DATA.isDemoData).toBe(true);
    for (const scenario of DEMO_DATA.scenarios) {
      expectAccepted(validateScenarioMeta(scenario));
      for (const override of Object.values(scenario.applianceOverrides)) {
        expectAccepted(validateOverride(override, billing));
      }
    }
  });
});

describe('Robustness: validators never throw (6.14) and results have the documented shape', () => {
  const WEIRD: readonly unknown[] = [
    null,
    undefined,
    [],
    'x',
    1,
    true,
    Symbol('s'),
    10n,
    () => 1,
    new Map(),
  ];

  /** The draft layers take typed drafts; this is the one place that feeds them anything else. */
  function asType<T>(value: unknown): T {
    return value as T;
  }

  it.each(WEIRD.map((candidate) => [typeof candidate, candidate] as const))(
    'value-layer validators return a failure for a %s candidate',
    (_type, candidate) => {
      for (const run of [
        () => validateAppliance(candidate, BILLING),
        () => validateSettings(candidate),
        () => validateOverride(candidate, BILLING),
        () => validateScenarioMeta(candidate),
      ]) {
        expect(run).not.toThrow();
        const result = run();
        expect(result.isValid).toBe(false);
        expect(Object.keys(result).sort()).toEqual(['errors', 'isValid']);
        expect(Object.keys(result.errors).length).toBeGreaterThan(0);
      }
    }
  );

  it.each(WEIRD.map((candidate) => [typeof candidate, candidate] as const))(
    'draft-layer validators treat a %s draft as empty text',
    (_type, candidate) => {
      for (const run of [
        () => validateApplianceDraft(asType<ApplianceDraft>(candidate), BILLING),
        () => validateSettingsDraft(asType<SettingsDraft>(candidate)),
        () => validateScenarioMetaDraft(asType<{ name: string; description: string }>(candidate)),
        () => validateOverrideInput('quantity', asType<string>(candidate), BILLING),
      ]) {
        expect(run).not.toThrow();
        expect(run().isValid).toBe(false);
      }
    }
  );

  it('draft layers ignore non-string field values (counted as empty text)', () => {
    const result = validateApplianceDraft(
      asType<ApplianceDraft>({ ...VALID_APPLIANCE_DRAFT, powerWatts: 500, name: null }),
      BILLING
    );
    expect(Object.keys(result.errors).sort()).toEqual(['name', 'powerWatts']);
    expect(result.errors.powerWatts).toBe('Power (W) is required.');
  });

  it('ignores inherited properties and unknown keys on valid candidates', () => {
    const inherited: unknown = Object.create(VALID_APPLIANCE);
    expect(validateAppliance(inherited, BILLING).isValid).toBe(false);
    const withExtra = validValue(validateAppliance({ ...VALID_APPLIANCE, extra: 1 }, BILLING));
    expect(Object.keys(withExtra)).not.toContain('extra');
  });

  it('isValid is true exactly when errors is empty', () => {
    const valid = validateAppliance(VALID_APPLIANCE, BILLING);
    const invalid = validateAppliance({ ...VALID_APPLIANCE, quantity: 0 }, BILLING);
    expect([valid.isValid, Object.keys(valid.errors).length === 0]).toEqual([true, true]);
    expect([invalid.isValid, Object.keys(invalid.errors).length === 0]).toEqual([false, false]);
  });
});
