/**
 * Calculation limits and Out_Of_Range propagation (design §4.4; requirements 39.2, 39.4, 39.7).
 *
 * Every function is pure and total for inputs within its declared types (design §4.4.1, OD-07).
 * Nothing here rounds (39.4): the only transformations are the
 * limit checks, the `-0` normalization, and the arithmetic named in each function.
 */
import {
  isOutOfRange,
  type CalculationLimit,
  type GuardedNumber,
  type GuardedPercentage,
  type OutOfRangeResult,
  type ResultField,
} from '../models/calculation';
import { MAX_COST_IDR, MAX_ENERGY_KWH } from '../models/limits';

/** Optional identification of a per-Appliance or per-category value (39.2). */
export type GuardIds = Pick<OutOfRangeResult, 'applianceId' | 'category'>;

const PERCENT_FACTOR = 100;

/** Plain `0` for `0` and `-0`, so no minus sign can be derived from a negative zero (design §4.1). */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function guardValue(
  value: number,
  limitValue: number,
  limit: CalculationLimit,
  field: ResultField,
  ids: GuardIds
): GuardedNumber {
  // Non-finite values fail the first test, so NaN and ±Infinity can never be returned (39.2).
  if (!Number.isFinite(value) || Math.abs(value) > limitValue) {
    return { kind: 'outOfRange', field, limit, ...ids };
  }
  return normalizeZero(value);
}

/**
 * Guards an unrounded energy value against `MAX_ENERGY_KWH` (39.2).
 *
 * A value whose absolute value equals the limit is returned as a number (37.11). Non-finite
 * values and values beyond the limit become an `OutOfRangeResult` with limit `maxEnergyKwh`.
 * `-0` is returned as `+0`.
 *
 * @param value - unrounded energy in kWh
 * @param field - the result field the value belongs to
 * @param ids - `applianceId` / `category` of a per-Appliance / per-category value
 */
export function guardEnergy(value: number, field: ResultField, ids: GuardIds = {}): GuardedNumber {
  return guardValue(value, MAX_ENERGY_KWH, 'maxEnergyKwh', field, ids);
}

/**
 * Guards an unrounded cost value against `MAX_COST_IDR` (39.2). Same rules as `guardEnergy`, with
 * limit `maxCostIdr`.
 *
 * @param value - unrounded cost in Rp
 * @param field - the result field the value belongs to
 * @param ids - `applianceId` / `category` of a per-Appliance / per-category value
 */
export function guardCost(value: number, field: ResultField, ids: GuardIds = {}): GuardedNumber {
  return guardValue(value, MAX_COST_IDR, 'maxCostIdr', field, ids);
}

/**
 * Sums guarded values left to right in list order, then guards the sum (39.7).
 *
 * Formula: `Σ values[i]`, `i = 0 … n−1`, starting from 0, so an empty list gives 0 (9.3).
 * If any term is an `OutOfRangeResult`, the result is an `OutOfRangeResult` for `field` carrying
 * the limit of the first such term; no partial sum is returned.
 *
 * @param values - the terms, in list order
 * @param field - the dependent result field of the sum
 * @param guard - `guardEnergy` or `guardCost`, applied to the finished sum
 */
export function sumGuarded(
  values: readonly GuardedNumber[],
  field: ResultField,
  guard: typeof guardEnergy
): GuardedNumber {
  let sum = 0;
  for (const term of values) {
    if (isOutOfRange(term)) {
      return { kind: 'outOfRange', field, limit: term.limit };
    }
    sum += term;
  }
  return guard(sum, field);
}

/**
 * Multiplies an energy by a tariff and guards the cost (39.7).
 *
 * Formula: `energy × tariff`. An `OutOfRangeResult` energy gives an `OutOfRangeResult` cost for
 * `field` with the energy's limit and identification (`applianceId`, `category`); otherwise the
 * product goes through `guardCost`.
 *
 * @param energy - unrounded energy in kWh, or an Out_Of_Range_Result
 * @param tariff - a valid tariff in Rp per kWh (the caller validates it)
 * @param field - the dependent result field of the cost
 */
export function multiplyGuarded(
  energy: GuardedNumber,
  tariff: number,
  field: ResultField
): GuardedNumber {
  if (isOutOfRange(energy)) {
    const { limit, applianceId, category } = energy;
    return {
      kind: 'outOfRange',
      field,
      limit,
      ...(applianceId === undefined ? {} : { applianceId }),
      ...(category === undefined ? {} : { category }),
    };
  }
  return guardCost(energy * tariff, field);
}

/**
 * Percentage_Change (design §4.1, §4.4; D-10, 16.4).
 *
 * Formula: `((simulated − baseline) / baseline) × 100`, in percentage points, unrounded.
 * An out-of-range operand (the simulated one first) gives an `OutOfRangeResult` for `field`
 * with that operand's limit (39.7). A zero baseline gives `null` without dividing. A quotient
 * that is not finite gives an `OutOfRangeResult` with limit `percentageNotFinite`.
 *
 * @param simulated - simulated value
 * @param baseline - Baseline value
 * @param field - the result field of the percentage
 */
export function percentageChange(
  simulated: GuardedNumber,
  baseline: GuardedNumber,
  field: ResultField
): GuardedPercentage {
  if (isOutOfRange(simulated)) {
    return { kind: 'outOfRange', field, limit: simulated.limit };
  }
  if (isOutOfRange(baseline)) {
    return { kind: 'outOfRange', field, limit: baseline.limit };
  }
  if (baseline === 0) {
    return null;
  }
  const percentage = ((simulated - baseline) / baseline) * PERCENT_FACTOR;
  if (!Number.isFinite(percentage)) {
    return { kind: 'outOfRange', field, limit: 'percentageNotFinite' };
  }
  return normalizeZero(percentage);
}
