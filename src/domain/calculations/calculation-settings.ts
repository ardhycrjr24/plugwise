/**
 * Internal checks of the inputs a calculation depends on (design §4.4.1, OD-04, OD-05).
 *
 * Not exported from the barrel `index.ts`: calculators share it, callers do not need it. It is
 * deliberately looser than `validateSettings` (8.1, 8.2), so the calculators can accept input that
 * normal Settings validation rejects.
 */
import { MIN_TARIFF_PER_KWH } from '../models/limits';
import type { FieldErrors } from '../models/validation-result';
import {
  accept,
  asRecord,
  checkBillingPeriodDays,
  collectErrors,
  formatLimitValue,
  readOwn,
  reject,
  type FieldCheck,
} from '../validation';

/** The two Settings fields a calculation depends on (OD-05). */
export interface CalculationSettings {
  readonly tariffPerKwh: number;
  readonly billingPeriodDays: number;
}

export type SettingsCheck =
  | { readonly ok: true; readonly value: CalculationSettings }
  | { readonly ok: false; readonly errors: FieldErrors };

/**
 * Checks a tariff for calculation (OD-04): any finite number ≥ 0. The 100,000 cap and the
 * two-decimal rule belong to `validateSettings`, and `MAX_COST_IDR` is enforced by the guards.
 */
export function checkCalculationTariff(rawTariff: unknown): FieldCheck<number> {
  return typeof rawTariff === 'number' &&
    Number.isFinite(rawTariff) &&
    rawTariff >= MIN_TARIFF_PER_KWH
    ? // `-0` passes the range check; use plain 0 so no minus sign can be derived from it (8.7).
      accept(rawTariff === 0 ? 0 : rawTariff)
    : reject(`Tariff must be ${formatLimitValue(MIN_TARIFF_PER_KWH)} or more.`);
}

/**
 * Validates only `tariffPerKwh` and `billingPeriodDays` (OD-04, OD-05, §4.4.1). `currency` and
 * `isExampleTariff` are not checked. Errors are keyed by the failing field; a non-object input
 * fails both fields.
 */
export function checkCalculationSettings(settings: unknown): SettingsCheck {
  const record = asRecord(settings);
  const tariffPerKwh = checkCalculationTariff(readOwn(record, 'tariffPerKwh'));
  const billingPeriodDays = checkBillingPeriodDays(readOwn(record, 'billingPeriodDays'));
  if (tariffPerKwh.ok && billingPeriodDays.ok) {
    return {
      ok: true,
      value: { tariffPerKwh: tariffPerKwh.value, billingPeriodDays: billingPeriodDays.value },
    };
  }
  return { ok: false, errors: collectErrors({ tariffPerKwh, billingPeriodDays }) };
}
