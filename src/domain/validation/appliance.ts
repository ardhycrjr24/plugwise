/**
 * Appliance validation in two layers (design §10.1, §10.4; requirements 6.1–6.10, 6.14, 6.16,
 * 6.17, 39.1).
 *
 * - Value layer: `validateAppliance(unknown)` checks types, finiteness, bounds, integer-ness and
 *   decimal places. A JSON string such as `"500"` is an invalid type (23.10), never coerced.
 * - Draft layer: `validateApplianceDraft(text)` trims the text fields (DP-7), converts numeric
 *   text with `parseDecimalInput` (6.11, D-16) and applies the same field rules to the result.
 *
 * The field checks at the top of this file are shared with the Settings, Override and Scenario
 * validators. Nothing here throws, whatever the input.
 */
import {
  APPLIANCE_CATEGORIES,
  type Appliance,
  type ApplianceCategory,
  type ApplianceDraft,
} from '../models/appliance';
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_FRACTION_DIGITS_HOURS,
  MAX_FRACTION_DIGITS_POWER,
  MAX_HOURS_PER_DAY,
  MAX_NAME_LENGTH,
  MAX_POWER_WATTS,
  MAX_QUANTITY,
  MIN_HOURS_PER_DAY,
  MIN_POWER_WATTS,
  MIN_QUANTITY,
} from '../models/limits';
import type { FieldErrors, ValidationResult } from '../models/validation-result';
import { isValidId } from '../factories/id-format';
import { parseDecimalInput } from './decimal-input';
import { codePointLength, isWhitespaceOnly, trimText } from './text';

/** Outcome of checking one field: the accepted value, or the single message for that field. */
export type FieldCheck<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

/** The Appliance fields a draft produces; the service adds the id (design §2.3). */
export type NewApplianceFields = Omit<Appliance, 'id'>;

/** `billingPeriodDays` of the Electricity_Settings in force; the upper bound of `daysPerPeriod` (6.7). */
export interface BillingPeriodOptions {
  readonly billingPeriodDays: number;
}

/** Options of `parseDecimalInput`, re-stated so callers need no second import. */
export interface DecimalFieldOptions {
  readonly isInteger: boolean;
  readonly fieldLabel: string;
}

export function accept<T>(value: T): FieldCheck<T> {
  return { ok: true, value };
}

export function reject(message: string): FieldCheck<never> {
  return { ok: false, message };
}

/** Builds the success result of a validator. */
export function validResult<T>(value: T): ValidationResult<T> {
  return { isValid: true, value, errors: {} };
}

/**
 * Collects the failing checks into `FieldErrors`, one message per field in the order given and
 * no entry for fields that pass (6.16, 8.8). `Object.fromEntries` defines own properties, so a
 * key such as `__proto__` cannot change the prototype of the result.
 */
export function collectErrors(checks: Readonly<Record<string, FieldCheck<unknown>>>): FieldErrors {
  const entries: [string, string][] = [];
  for (const [field, check] of Object.entries(checks)) {
    if (!check.ok) {
      entries.push([field, check.message]);
    }
  }
  return Object.fromEntries(entries);
}

/** Builds the failure result from errors that are known to be non-empty. */
export function invalidResult(errors: FieldErrors): ValidationResult<never> {
  return { isValid: false, errors };
}

/** True for objects made by `{}`, `JSON.parse` or `Object.create(null)`. */
export function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** The candidate itself when it is a plain object, otherwise an empty record (every field missing). */
export function asRecord(candidate: unknown): Readonly<Record<string, unknown>> {
  return isPlainObject(candidate) ? candidate : {};
}

/**
 * Reads an own property only, so inherited values never count as input. `Object.hasOwn` is not
 * used because the compiler `lib` is ES2020.
 */
export function readOwn(record: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Reads a draft field as text; anything that is not a string counts as empty text. */
export function readText(draft: unknown, key: string): string {
  const value = readOwn(asRecord(draft), key);
  return typeof value === 'string' ? value : '';
}

/**
 * Formats a limit for a message the way the id-ID Formatter would: `.` between thousands and `,`
 * as the decimal mark (`50.000`, `0,1`). The Formatter does not exist yet in the domain layer and
 * the domain may not use `Intl`, so this covers only the plain positive limits of design §3.1.
 */
export function formatLimitValue(value: number): string {
  const [integerPart = '', fractionPart] = String(value).split('.');
  const grouped = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fractionPart === undefined ? grouped : `${grouped},${fractionPart}`;
}

/**
 * Decimal-place rule of design §10.4 (D-15): `String(value)` must not use exponent form and may
 * have at most `maxFractionDigits` digits after the point. 12.34 and 7.25 pass; 12.345 fails.
 */
export function hasTooManyDecimalPlaces(value: number, maxFractionDigits: number): boolean {
  const text = String(value);
  if (text.includes('e')) {
    return true;
  }
  const pointIndex = text.indexOf('.');
  return pointIndex !== -1 && text.length - pointIndex - 1 > maxFractionDigits;
}

/** Messages and bounds of one decimal field. */
export interface DecimalRule {
  readonly min: number;
  readonly max: number;
  readonly maxFractionDigits: number;
  readonly notNumberMessage: string;
  readonly belowMinMessage: string;
  readonly aboveMaxMessage: string;
  readonly tooManyDecimalsMessage: string;
}

/**
 * Checks a number against a rule. Order: type and finiteness, minimum, maximum, decimal places,
 * so `NaN`, `Infinity` and `-Infinity` never reach a comparison and one message results.
 */
export function checkDecimal(value: unknown, rule: DecimalRule): FieldCheck<number> {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return reject(rule.notNumberMessage);
  }
  if (value < rule.min) {
    return reject(rule.belowMinMessage);
  }
  if (value > rule.max) {
    return reject(rule.aboveMaxMessage);
  }
  if (hasTooManyDecimalPlaces(value, rule.maxFractionDigits)) {
    return reject(rule.tooManyDecimalsMessage);
  }
  return accept(value);
}

/** Checks a whole number from `min` to `max`; `message` names the field and both limits. */
export function checkInteger(
  value: unknown,
  min: number,
  max: number,
  message: string
): FieldCheck<number> {
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) {
    return accept(value);
  }
  return reject(message);
}

/**
 * Runs `parseDecimalInput` on `raw` (6.11) and, when the text parses, applies `check` to the
 * number. A parse error is that field's single message. Text of about 400 digits parses to
 * `Infinity`; `check` rejects it because it is not finite.
 */
export function checkDecimalText(
  raw: string,
  options: DecimalFieldOptions,
  check: (value: unknown) => FieldCheck<number>
): FieldCheck<number> {
  const parsed = parseDecimalInput(raw, options);
  return parsed.ok ? check(parsed.value) : reject(parsed.message);
}

const POWER_RULE: DecimalRule = {
  min: MIN_POWER_WATTS,
  max: MAX_POWER_WATTS,
  maxFractionDigits: MAX_FRACTION_DIGITS_POWER,
  notNumberMessage: `Power must be a number from ${formatLimitValue(MIN_POWER_WATTS)} to ${formatLimitValue(MAX_POWER_WATTS)} W.`,
  belowMinMessage: `Power must be at least ${formatLimitValue(MIN_POWER_WATTS)} W.`,
  aboveMaxMessage: `Power can be at most ${formatLimitValue(MAX_POWER_WATTS)} W.`,
  tooManyDecimalsMessage: `Power can have at most ${MAX_FRACTION_DIGITS_POWER} decimal places.`,
};

const HOURS_RULE: DecimalRule = {
  min: MIN_HOURS_PER_DAY,
  max: MAX_HOURS_PER_DAY,
  maxFractionDigits: MAX_FRACTION_DIGITS_HOURS,
  notNumberMessage: `Hours per day must be a number from ${formatLimitValue(MIN_HOURS_PER_DAY)} to ${formatLimitValue(MAX_HOURS_PER_DAY)}.`,
  belowMinMessage: `Hours per day must be at least ${formatLimitValue(MIN_HOURS_PER_DAY)}.`,
  aboveMaxMessage: `Hours per day can be at most ${formatLimitValue(MAX_HOURS_PER_DAY)}.`,
  tooManyDecimalsMessage: `Hours per day can have at most ${MAX_FRACTION_DIGITS_HOURS} decimal places.`,
};

/** Name rule shared by Appliances (6.1, 6.2) and Scenarios (17.2); `label` opens the message. */
export function checkName(value: unknown, label: string): FieldCheck<string> {
  if (typeof value !== 'string' || isWhitespaceOnly(value)) {
    return reject(`${label} is required.`);
  }
  if (codePointLength(value) > MAX_NAME_LENGTH) {
    return reject(`${label} can be at most ${MAX_NAME_LENGTH} characters.`);
  }
  return accept(value);
}

/** Description text rule (6.10, 17.2): a string of at most 500 code points; the empty string passes. */
export function checkDescriptionText(value: unknown, label: string): FieldCheck<string> {
  if (typeof value !== 'string') {
    return reject(`${label} must be text of at most ${MAX_DESCRIPTION_LENGTH} characters.`);
  }
  if (codePointLength(value) > MAX_DESCRIPTION_LENGTH) {
    return reject(`${label} can be at most ${MAX_DESCRIPTION_LENGTH} characters.`);
  }
  return accept(value);
}

/** Appliance description rule (6.10): absent (`undefined`) is valid, otherwise as `checkDescriptionText`. */
export function checkOptionalDescription(
  value: unknown,
  label: string
): FieldCheck<string | undefined> {
  return value === undefined ? accept(undefined) : checkDescriptionText(value, label);
}

/** Category rule (6.3): exactly one of the six names, case-sensitive. */
export function checkCategory(value: unknown): FieldCheck<ApplianceCategory> {
  const category = APPLIANCE_CATEGORIES.find((candidate) => candidate === value);
  return category === undefined ? reject('Choose a category.') : accept(category);
}

/**
 * Id rule: a string in `ID_PATTERN` that is not a forbidden name (design §3.9, DP-10). The
 * draft layer has no id; the value layer needs one because `Appliance.id` is required.
 */
export function checkApplianceId(value: unknown): FieldCheck<string> {
  if (typeof value === 'string' && isValidId(value)) {
    return accept(value);
  }
  return reject('Id must be 1 to 100 letters, digits, hyphens or underscores.');
}

/** `powerWatts` rule (6.4, 6.5, 39.1). */
export function checkPowerWatts(value: unknown): FieldCheck<number> {
  return checkDecimal(value, POWER_RULE);
}

/** `hoursPerDay` rule (6.6, 39.1); Overrides use it too (23.13). */
export function checkHoursPerDay(value: unknown): FieldCheck<number> {
  return checkDecimal(value, HOURS_RULE);
}

/**
 * `daysPerPeriod` rule (6.7): an integer from 1 to `billingPeriodDays`. If `billingPeriodDays`
 * itself is not a usable number every comparison is false, so the field is rejected.
 */
export function checkDaysPerPeriod(value: unknown, billingPeriodDays: number): FieldCheck<number> {
  return checkInteger(
    value,
    1,
    billingPeriodDays,
    `Days per period must be a whole number from 1 to ${billingPeriodDays} (your billing period).`
  );
}

/** `quantity` rule (6.8, 6.9, 39.1). */
export function checkQuantity(value: unknown): FieldCheck<number> {
  return checkInteger(
    value,
    MIN_QUANTITY,
    MAX_QUANTITY,
    `Quantity must be a whole number from ${MIN_QUANTITY} to ${MAX_QUANTITY}.`
  );
}

/** Text options of `parseDecimalInput` for each numeric Appliance field (labels as in §10.2). */
export const DECIMAL_FIELD_OPTIONS = {
  powerWatts: { isInteger: false, fieldLabel: 'Power (W)' },
  hoursPerDay: { isInteger: false, fieldLabel: 'Hours per day' },
  daysPerPeriod: { isInteger: true, fieldLabel: 'Days per period' },
  quantity: { isInteger: true, fieldLabel: 'Quantity' },
} as const satisfies Readonly<Record<string, DecimalFieldOptions>>;

/**
 * Validates a candidate Appliance of unknown type (value layer). `candidate` must hold every
 * field of `Appliance`; `description` may be absent. Strings are not trimmed and numeric strings
 * are type errors. Returns one message per failing field (6.16) and never throws (6.14).
 * The result is a fresh object that holds only the known fields.
 *
 * @param candidate - any value, usually parsed JSON
 * @param options - `billingPeriodDays` of the settings in force, the upper bound of `daysPerPeriod`
 */
export function validateAppliance(
  candidate: unknown,
  options: BillingPeriodOptions
): ValidationResult<Appliance> {
  const record = asRecord(candidate);
  const id = checkApplianceId(readOwn(record, 'id'));
  const name = checkName(readOwn(record, 'name'), 'Name');
  const category = checkCategory(readOwn(record, 'category'));
  const powerWatts = checkPowerWatts(readOwn(record, 'powerWatts'));
  const hoursPerDay = checkHoursPerDay(readOwn(record, 'hoursPerDay'));
  const daysPerPeriod = checkDaysPerPeriod(
    readOwn(record, 'daysPerPeriod'),
    options.billingPeriodDays
  );
  const quantity = checkQuantity(readOwn(record, 'quantity'));
  const description = checkOptionalDescription(readOwn(record, 'description'), 'Description');
  if (
    id.ok &&
    name.ok &&
    category.ok &&
    powerWatts.ok &&
    hoursPerDay.ok &&
    daysPerPeriod.ok &&
    quantity.ok &&
    description.ok
  ) {
    return validResult({
      id: id.value,
      name: name.value,
      category: category.value,
      powerWatts: powerWatts.value,
      hoursPerDay: hoursPerDay.value,
      daysPerPeriod: daysPerPeriod.value,
      quantity: quantity.value,
      ...(description.value === undefined ? {} : { description: description.value }),
    });
  }
  return invalidResult(
    collectErrors({
      id,
      name,
      category,
      powerWatts,
      hoursPerDay,
      daysPerPeriod,
      quantity,
      description,
    })
  );
}

/**
 * Validates the text of an Appliance form (draft layer). `name` and `description` are trimmed
 * (DP-7); an empty description becomes an absent one (design §10.3). Numeric text goes through
 * `parseDecimalInput`, whose message is the field's only message when the text is rejected
 * (6.11); a parsed number then meets the same rules as the value layer, including the
 * `Infinity` that about 400 digits parse to. Non-string draft fields count as empty text.
 *
 * @param draft - the form state, every field as typed
 * @param options - `billingPeriodDays` of the settings in force
 * @returns the Appliance fields without an id; the service assigns it
 */
export function validateApplianceDraft(
  draft: ApplianceDraft,
  options: BillingPeriodOptions
): ValidationResult<NewApplianceFields> {
  const trimmedDescription = trimText(readText(draft, 'description'));
  const name = checkName(trimText(readText(draft, 'name')), 'Name');
  const category = checkCategory(readText(draft, 'category'));
  const powerWatts = checkDecimalText(
    readText(draft, 'powerWatts'),
    DECIMAL_FIELD_OPTIONS.powerWatts,
    checkPowerWatts
  );
  const hoursPerDay = checkDecimalText(
    readText(draft, 'hoursPerDay'),
    DECIMAL_FIELD_OPTIONS.hoursPerDay,
    checkHoursPerDay
  );
  const daysPerPeriod = checkDecimalText(
    readText(draft, 'daysPerPeriod'),
    DECIMAL_FIELD_OPTIONS.daysPerPeriod,
    (value) => checkDaysPerPeriod(value, options.billingPeriodDays)
  );
  const quantity = checkDecimalText(
    readText(draft, 'quantity'),
    DECIMAL_FIELD_OPTIONS.quantity,
    checkQuantity
  );
  const description = checkOptionalDescription(
    trimmedDescription === '' ? undefined : trimmedDescription,
    'Description'
  );
  if (
    name.ok &&
    category.ok &&
    powerWatts.ok &&
    hoursPerDay.ok &&
    daysPerPeriod.ok &&
    quantity.ok &&
    description.ok
  ) {
    return validResult({
      name: name.value,
      category: category.value,
      powerWatts: powerWatts.value,
      hoursPerDay: hoursPerDay.value,
      daysPerPeriod: daysPerPeriod.value,
      quantity: quantity.value,
      ...(description.value === undefined ? {} : { description: description.value }),
    });
  }
  return invalidResult(
    collectErrors({ name, category, powerWatts, hoursPerDay, daysPerPeriod, quantity, description })
  );
}
