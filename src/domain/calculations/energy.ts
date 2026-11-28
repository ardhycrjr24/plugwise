/**
 * Energy_Calculator (design §4.1–§4.4; requirements 9.1–9.7, 11.1, 39.2, 39.4, 39.7).
 *
 * Every function is pure and total for inputs within its declared types (design §4.4.1, OD-07):
 * type-valid input that fails domain validation becomes a `CalcOutcome` error, never an exception.
 * Nothing is rounded (39.4).
 */
import type { Appliance, ApplianceId } from '../models/appliance';
import type { CalcOutcome, GuardedNumber } from '../models/calculation';
import type { FieldErrors } from '../models/validation-result';
import { asRecord, readOwn, validateAppliance } from '../validation';
import { guardEnergy, sumGuarded } from './guards';

/** Watt-hours per kilowatt-hour. */
const WATT_HOURS_PER_KWH = 1000;

/** Error key for a rejected candidate whose `id` is not a string (design §4.3). */
const UNKNOWN_APPLIANCE_ID = '(unknown)';

/**
 * Unrounded energy of a valid Appliance in kWh. The caller guarantees validity, so this hot path
 * does not validate or guard. Also used by the Scenario engine (design §5); not part of any barrel.
 *
 * Formula: `(powerWatts × hoursPerDay × daysPerPeriod × quantity) / 1000`.
 * The multiplication order is fixed by design §4.1 so results are reproducible bit for bit (30.4).
 */
export function energyOf(appliance: Appliance): number {
  return (
    (appliance.powerWatts * appliance.hoursPerDay * appliance.daysPerPeriod * appliance.quantity) /
    WATT_HOURS_PER_KWH
  );
}

function idOfCandidate(candidate: unknown): string {
  const id = readOwn(asRecord(candidate), 'id');
  return typeof id === 'string' ? id : UNKNOWN_APPLIANCE_ID;
}

type ValidatedAppliance =
  | { readonly ok: true; readonly appliance: Appliance }
  | { readonly ok: false; readonly id: ApplianceId; readonly errors: FieldErrors };

function checkAppliance(candidate: unknown, billingPeriodDays: number): ValidatedAppliance {
  const result = validateAppliance(candidate, { billingPeriodDays });
  return result.isValid
    ? { ok: true, appliance: result.value }
    : { ok: false, id: idOfCandidate(candidate), errors: result.errors };
}

function energyOfValid(appliance: Appliance): GuardedNumber {
  return guardEnergy(energyOf(appliance), 'applianceEnergyKwh', { applianceId: appliance.id });
}

/**
 * Appliance_Energy in kWh (9.1, 9.6).
 *
 * Formula: `(powerWatts × hoursPerDay × daysPerPeriod × quantity) / 1000`.
 * The Appliance is validated first with `validateAppliance`, `daysPerPeriod` checked against
 * `billingPeriodDays`. A rejected Appliance returns `invalidAppliances` with exactly the
 * Validator's errors under its `id` (`'(unknown)'` when the id is not a string).
 *
 * @param appliance - any value; usually a stored Appliance
 * @param billingPeriodDays - the billing period in force
 */
export function calculateApplianceEnergy(
  appliance: unknown,
  billingPeriodDays: number
): CalcOutcome<GuardedNumber> {
  const checked = checkAppliance(appliance, billingPeriodDays);
  if (!checked.ok) {
    return {
      ok: false,
      error: {
        kind: 'invalidAppliances',
        applianceErrors: Object.fromEntries([[checked.id, checked.errors]]),
      },
    };
  }
  return { ok: true, value: energyOfValid(checked.appliance) };
}

/**
 * Total energy in kWh (9.2, 9.3, 9.7, 39.7).
 *
 * Formula: `Σ Appliance_Energy` over the list, left to right in list order, each entry once;
 * an empty list gives 0. Every entry is validated first. If any is rejected, the result is one
 * `invalidAppliances` error listing every rejected `id` and no number (never a partial sum).
 * If two rejected entries share an id, the errors of the first are kept.
 *
 * @param appliances - any values; usually the stored Appliances
 * @param billingPeriodDays - the billing period in force
 */
export function calculateTotalEnergy(
  appliances: readonly unknown[],
  billingPeriodDays: number
): CalcOutcome<GuardedNumber> {
  const valid: Appliance[] = [];
  const rejected = new Map<ApplianceId, FieldErrors>();
  for (const candidate of appliances) {
    const checked = checkAppliance(candidate, billingPeriodDays);
    if (checked.ok) {
      valid.push(checked.appliance);
    } else if (!rejected.has(checked.id)) {
      rejected.set(checked.id, checked.errors);
    }
  }
  if (rejected.size > 0) {
    return {
      ok: false,
      error: { kind: 'invalidAppliances', applianceErrors: Object.fromEntries(rejected) },
    };
  }
  return {
    ok: true,
    value: sumGuarded(valid.map(energyOfValid), 'totalEnergyKwh', guardEnergy),
  };
}
