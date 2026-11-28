/**
 * Cost_Calculator (design §4.1–§4.4; requirements 10.1–10.7, 11.1, 39.2, 39.4, 39.7).
 *
 * Every function is pure and total for inputs within its declared types (design §4.4.1, OD-07):
 * type-valid input that fails domain validation becomes a `CalcOutcome` error, never an exception.
 * Nothing is rounded (39.4).
 */
import { APPLIANCE_CATEGORIES } from '../models/appliance';
import type {
  CalcOutcome,
  CalculationLimit,
  GuardedNumber,
  ResultField,
} from '../models/calculation';
import { asRecord, readOwn } from '../validation';
import { checkCalculationSettings, checkCalculationTariff } from './calculation-settings';
import { calculateTotalEnergy } from './energy';
import { multiplyGuarded } from './guards';

const KNOWN_LIMITS: readonly CalculationLimit[] = [
  'maxEnergyKwh',
  'maxCostIdr',
  'percentageNotFinite',
];

const INVALID_ENERGY_MESSAGE =
  'Energy must be a finite number of 0 kWh or more, or an out-of-range result.';

/**
 * Reads an incoming Out_Of_Range_Result of unknown type. Only its limit and identification matter
 * for propagation (39.7); the result is rebuilt from validated parts.
 */
function readOutOfRangeEnergy(value: unknown): GuardedNumber | null {
  const record = asRecord(value);
  const kind = readOwn(record, 'kind');
  const limit = readOwn(record, 'limit');
  const applianceId = readOwn(record, 'applianceId');
  const category = readOwn(record, 'category');
  const knownLimit = KNOWN_LIMITS.find((candidate) => candidate === limit);
  if (kind !== 'outOfRange' || knownLimit === undefined) {
    return null;
  }
  const knownCategory = APPLIANCE_CATEGORIES.find((candidate) => candidate === category);
  return {
    kind: 'outOfRange',
    field: 'applianceEnergyKwh',
    limit: knownLimit,
    ...(typeof applianceId === 'string' ? { applianceId } : {}),
    ...(knownCategory === undefined ? {} : { category: knownCategory }),
  };
}

/**
 * Estimated_Cost in Rp (10.1, 10.4, 10.5, 10.7, 39.7; OD-03, OD-04).
 *
 * Formula: `energyKwh × tariffPerKwh`, unrounded. The tariff is any finite number ≥ 0; otherwise
 * the result is `invalidTariff`. Unlike `validateSettings` (8.1, 8.2), this does not apply the
 * 100,000 cap or the two-decimal rule, so the calculator can accept a tariff that normal Settings
 * validation rejects (design §4.4.1, OD-04). A product above `MAX_COST_IDR` still becomes an
 * out-of-range result (`maxCostIdr`) through the guards.
 *
 * The energy must be a finite number ≥ 0 or an Out_Of_Range_Result, otherwise `invalidEnergy`. An
 * out-of-range energy is valid input and propagates as an out-of-range cost. When both inputs are
 * wrong, only `invalidTariff` is returned (OD-03).
 *
 * @param energyKwh - unrounded energy in kWh, or an Out_Of_Range_Result
 * @param tariffPerKwh - tariff in Rp per kWh
 * @param field - result field of the cost; defaults to the per-Appliance cost
 */
export function calculateCost(
  energyKwh: unknown,
  tariffPerKwh: unknown,
  field: ResultField = 'applianceEstimatedCost'
): CalcOutcome<GuardedNumber> {
  const tariff = checkCalculationTariff(tariffPerKwh);
  if (!tariff.ok) {
    return { ok: false, error: { kind: 'invalidTariff', message: tariff.message } };
  }
  const outOfRangeEnergy = readOutOfRangeEnergy(energyKwh);
  if (outOfRangeEnergy !== null) {
    return { ok: true, value: multiplyGuarded(outOfRangeEnergy, tariff.value, field) };
  }
  if (typeof energyKwh !== 'number' || !Number.isFinite(energyKwh) || energyKwh < 0) {
    return { ok: false, error: { kind: 'invalidEnergy', message: INVALID_ENERGY_MESSAGE } };
  }
  return { ok: true, value: multiplyGuarded(energyKwh, tariff.value, field) };
}

/**
 * Total Estimated_Cost in Rp (10.2, 10.6, 39.7; OD-03, OD-05).
 *
 * Formula: `totalEnergyKwh × tariffPerKwh` where the total energy is the sum of Requirement 9.2;
 * an empty list gives 0. Only `tariffPerKwh` (finite, ≥ 0) and `billingPeriodDays` (integer 1 to
 * 366) of `settings` are validated, with `invalidSettings` keyed by the failing field. `currency`
 * and `isExampleTariff` are not preconditions, so the calculator can accept settings that
 * `validateSettings` would reject (design §4.4.1, OD-05). `invalidSettings` is reported before
 * `invalidAppliances` (OD-03). Any rejected Appliance returns the `invalidAppliances` error of the
 * Energy_Calculator, never a partial sum. An out-of-range total energy gives an out-of-range total
 * cost.
 *
 * @param appliances - any values; usually the stored Appliances
 * @param settings - any value; usually the stored Electricity_Settings
 */
export function calculateTotalCost(
  appliances: readonly unknown[],
  settings: unknown
): CalcOutcome<GuardedNumber> {
  const checkedSettings = checkCalculationSettings(settings);
  if (!checkedSettings.ok) {
    return { ok: false, error: { kind: 'invalidSettings', errors: checkedSettings.errors } };
  }
  const { tariffPerKwh, billingPeriodDays } = checkedSettings.value;
  const energy = calculateTotalEnergy(appliances, billingPeriodDays);
  if (!energy.ok) {
    return energy;
  }
  return { ok: true, value: multiplyGuarded(energy.value, tariffPerKwh, 'totalEstimatedCost') };
}
