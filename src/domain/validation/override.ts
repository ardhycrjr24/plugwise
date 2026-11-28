/**
 * Override validation in two layers (design §5.3, §10.1; requirements 6.6–6.9, 15.6, 23.13,
 * 23.15, 39.1). An Override may hold only the four keys of `OVERRIDABLE_FIELDS`; it can never
 * carry `powerWatts`, a name, a category or a description (D-2, D-11).
 */
import {
  OVERRIDABLE_FIELDS,
  type ApplianceOverride,
  type OverridableNumericField,
} from '../models/scenario';
import type { ValidationResult } from '../models/validation-result';
import {
  DECIMAL_FIELD_OPTIONS,
  accept,
  checkDaysPerPeriod,
  checkDecimalText,
  checkHoursPerDay,
  checkQuantity,
  collectErrors,
  invalidResult,
  isPlainObject,
  readOwn,
  reject,
  validResult,
  type BillingPeriodOptions,
  type DecimalFieldOptions,
  type FieldCheck,
} from './appliance';

const OVERRIDE_KEYS_TEXT = OVERRIDABLE_FIELDS.join(', ');

interface NumericOverrideRule {
  readonly options: DecimalFieldOptions;
  readonly check: (value: unknown, billingPeriodDays: number) => FieldCheck<number>;
}

const NUMERIC_OVERRIDE_RULES: Readonly<Record<OverridableNumericField, NumericOverrideRule>> = {
  hoursPerDay: { options: DECIMAL_FIELD_OPTIONS.hoursPerDay, check: checkHoursPerDay },
  daysPerPeriod: { options: DECIMAL_FIELD_OPTIONS.daysPerPeriod, check: checkDaysPerPeriod },
  quantity: { options: DECIMAL_FIELD_OPTIONS.quantity, check: checkQuantity },
};

/** An Override field may be absent (`undefined`); a present value must pass `check`. */
function checkIfPresent<T>(
  value: unknown,
  check: (present: unknown) => FieldCheck<T>
): FieldCheck<T | undefined> {
  return value === undefined ? accept(undefined) : check(value);
}

function checkIsExcluded(value: unknown): FieldCheck<boolean> {
  return typeof value === 'boolean'
    ? accept(value)
    : reject('Excluded flag must be true or false.');
}

/**
 * Validates a candidate Override of unknown type (value layer; 23.13, 23.15). It must be a plain
 * object. Only the four overridable keys are allowed; every other own key gets an error keyed by
 * that key (so `powerWatts` is reported by name). `hoursPerDay`, `daysPerPeriod` and `quantity`
 * follow the Appliance rules, with `daysPerPeriod` against `billingPeriodDays`; `isExcluded` must
 * be a boolean. A key whose value is `undefined` counts as absent. The empty object is valid
 * (design §5.3); the app never produces one (17.12). Never throws.
 *
 * @param candidate - any value, usually parsed JSON
 * @param options - the `billingPeriodDays` that bounds `daysPerPeriod`; use the file's own value when importing (23.10)
 */
export function validateOverride(
  candidate: unknown,
  options: BillingPeriodOptions
): ValidationResult<ApplianceOverride> {
  if (!isPlainObject(candidate)) {
    return invalidResult({
      override: `Override must be an object with only these keys: ${OVERRIDE_KEYS_TEXT}.`,
    });
  }
  const hoursPerDay = checkIfPresent(readOwn(candidate, 'hoursPerDay'), checkHoursPerDay);
  const daysPerPeriod = checkIfPresent(readOwn(candidate, 'daysPerPeriod'), (value) =>
    checkDaysPerPeriod(value, options.billingPeriodDays)
  );
  const quantity = checkIfPresent(readOwn(candidate, 'quantity'), checkQuantity);
  const isExcluded = checkIfPresent(readOwn(candidate, 'isExcluded'), checkIsExcluded);
  const unknownKeys = Object.fromEntries(
    Object.keys(candidate)
      .filter((key) => !OVERRIDABLE_FIELDS.some((field) => field === key))
      .map((key) => [
        key,
        reject(`${key} cannot be overridden. Only these keys are allowed: ${OVERRIDE_KEYS_TEXT}.`),
      ])
  );
  if (
    hoursPerDay.ok &&
    daysPerPeriod.ok &&
    quantity.ok &&
    isExcluded.ok &&
    Object.keys(unknownKeys).length === 0
  ) {
    return validResult({
      ...(hoursPerDay.value === undefined ? {} : { hoursPerDay: hoursPerDay.value }),
      ...(daysPerPeriod.value === undefined ? {} : { daysPerPeriod: daysPerPeriod.value }),
      ...(quantity.value === undefined ? {} : { quantity: quantity.value }),
      ...(isExcluded.value === undefined ? {} : { isExcluded: isExcluded.value }),
    });
  }
  return invalidResult(
    collectErrors({ hoursPerDay, daysPerPeriod, quantity, isExcluded, ...unknownKeys })
  );
}

/**
 * Validates the text typed into one Simulator input (draft layer; 15.6). The text goes through
 * `parseDecimalInput` (6.11); a parsed number then meets the same rule as in `validateOverride`.
 * The result is keyed by `field` and holds the number, never an Override object, so the
 * Simulator keeps the typed text and the error together.
 *
 * @param field - the overridable numeric field the text belongs to
 * @param raw - the text as typed
 * @param options - the `billingPeriodDays` that bounds `daysPerPeriod`
 */
export function validateOverrideInput(
  field: OverridableNumericField,
  raw: string,
  options: BillingPeriodOptions
): ValidationResult<number> {
  const rule = NUMERIC_OVERRIDE_RULES[field];
  const check = checkDecimalText(typeof raw === 'string' ? raw : '', rule.options, (value) =>
    rule.check(value, options.billingPeriodDays)
  );
  return check.ok ? validResult(check.value) : invalidResult({ [field]: check.message });
}
