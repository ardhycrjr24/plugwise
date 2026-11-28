/**
 * Electricity settings validation in two layers (design §10.1, §10.4; requirements 8.1–8.4, 8.8,
 * 8.10, 8.11, 39.1). The check that a reduced `billingPeriodDays` still covers every stored
 * `daysPerPeriod` (8.5) is a separate helper (Task 11.2) and is not part of these validators.
 */
import {
  MAX_FRACTION_DIGITS_TARIFF,
  MAX_TARIFF_PER_KWH,
  MAX_BILLING_PERIOD_DAYS,
  MIN_BILLING_PERIOD_DAYS,
  MIN_TARIFF_PER_KWH,
  SUPPORTED_CURRENCY,
} from '../models/limits';
import type { ElectricitySettings, SettingsDraft } from '../models/settings';
import type { ValidationResult } from '../models/validation-result';
import {
  accept,
  asRecord,
  checkDecimal,
  checkDecimalText,
  checkInteger,
  collectErrors,
  formatLimitValue,
  invalidResult,
  readOwn,
  readText,
  reject,
  validResult,
  type DecimalRule,
  type FieldCheck,
} from './appliance';

/** The Settings fields a draft produces; `isExampleTariff` is never typed in a form (§3.2, §6.4). */
export type SettingsFields = Omit<ElectricitySettings, 'isExampleTariff'>;

const TARIFF_RULE: DecimalRule = {
  min: MIN_TARIFF_PER_KWH,
  max: MAX_TARIFF_PER_KWH,
  maxFractionDigits: MAX_FRACTION_DIGITS_TARIFF,
  notNumberMessage: `Tariff must be a number from ${formatLimitValue(MIN_TARIFF_PER_KWH)} to Rp${formatLimitValue(MAX_TARIFF_PER_KWH)} per kWh.`,
  belowMinMessage: `Tariff must be ${formatLimitValue(MIN_TARIFF_PER_KWH)} or more.`,
  aboveMaxMessage: `Tariff can be at most Rp${formatLimitValue(MAX_TARIFF_PER_KWH)} per kWh.`,
  tooManyDecimalsMessage: `Tariff can have at most ${MAX_FRACTION_DIGITS_TARIFF} decimal places.`,
};

const TARIFF_TEXT_OPTIONS = { isInteger: false, fieldLabel: 'Tariff' } as const;
const BILLING_PERIOD_TEXT_OPTIONS = { isInteger: true, fieldLabel: 'Billing period' } as const;

/** `tariffPerKwh` rule (8.1, 8.2, 39.1): finite, 0 to 100,000, at most 2 decimal places; 0 is valid. */
export function checkTariffPerKwh(value: unknown): FieldCheck<number> {
  const check = checkDecimal(value, TARIFF_RULE);
  // `-0` passes the range check; store plain 0 so no minus sign can ever be derived from it (8.7).
  return check.ok && check.value === 0 ? accept(0) : check;
}

/** `billingPeriodDays` rule (8.4, 39.1): a whole number from 1 to 366. */
export function checkBillingPeriodDays(value: unknown): FieldCheck<number> {
  return checkInteger(
    value,
    MIN_BILLING_PERIOD_DAYS,
    MAX_BILLING_PERIOD_DAYS,
    `Billing period must be a whole number of days from ${MIN_BILLING_PERIOD_DAYS} to ${MAX_BILLING_PERIOD_DAYS}.`
  );
}

/** `currency` rule (8.3): exactly `'IDR'`. */
export function checkCurrency(value: unknown): FieldCheck<typeof SUPPORTED_CURRENCY> {
  return value === SUPPORTED_CURRENCY
    ? accept(SUPPORTED_CURRENCY)
    : reject('Currency must be IDR.');
}

/** `isExampleTariff` rule (8.11): present and boolean. */
export function checkIsExampleTariff(value: unknown): FieldCheck<boolean> {
  return typeof value === 'boolean'
    ? accept(value)
    : reject('Example tariff flag must be true or false.');
}

/**
 * Validates candidate settings of unknown type (value layer). Reports every invalid field in one
 * result (8.8) and never throws. Numeric strings are type errors and nothing is trimmed.
 *
 * @param candidate - any value, usually parsed JSON
 */
export function validateSettings(candidate: unknown): ValidationResult<ElectricitySettings> {
  const record = asRecord(candidate);
  const tariffPerKwh = checkTariffPerKwh(readOwn(record, 'tariffPerKwh'));
  const currency = checkCurrency(readOwn(record, 'currency'));
  const billingPeriodDays = checkBillingPeriodDays(readOwn(record, 'billingPeriodDays'));
  const isExampleTariff = checkIsExampleTariff(readOwn(record, 'isExampleTariff'));
  if (tariffPerKwh.ok && currency.ok && billingPeriodDays.ok && isExampleTariff.ok) {
    return validResult({
      tariffPerKwh: tariffPerKwh.value,
      currency: currency.value,
      billingPeriodDays: billingPeriodDays.value,
      isExampleTariff: isExampleTariff.value,
    });
  }
  return invalidResult(
    collectErrors({ tariffPerKwh, currency, billingPeriodDays, isExampleTariff })
  );
}

/**
 * Validates the text of the Settings form (draft layer). Numeric text goes through
 * `parseDecimalInput` (6.11); the parsed numbers then meet the value-layer rules, including the
 * rejection of the `Infinity` that about 400 digits parse to. `currency` is compared as typed,
 * without trimming. `isExampleTariff` is not part of the draft (design §6.4).
 *
 * @param draft - the form state, every field as typed
 */
export function validateSettingsDraft(draft: SettingsDraft): ValidationResult<SettingsFields> {
  const tariffPerKwh = checkDecimalText(
    readText(draft, 'tariffPerKwh'),
    TARIFF_TEXT_OPTIONS,
    checkTariffPerKwh
  );
  const currency = checkCurrency(readText(draft, 'currency'));
  const billingPeriodDays = checkDecimalText(
    readText(draft, 'billingPeriodDays'),
    BILLING_PERIOD_TEXT_OPTIONS,
    checkBillingPeriodDays
  );
  if (tariffPerKwh.ok && currency.ok && billingPeriodDays.ok) {
    return validResult({
      tariffPerKwh: tariffPerKwh.value,
      currency: currency.value,
      billingPeriodDays: billingPeriodDays.value,
    });
  }
  return invalidResult(collectErrors({ tariffPerKwh, currency, billingPeriodDays }));
}
