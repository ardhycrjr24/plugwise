/**
 * Comparison_Calculator (design §4.1, §4.2, §5.3, §5.4; requirements 7.8, 15.10, 16.4–16.7, 16.9,
 * 16.11, 16.12, 19.1–19.3, 39.7; decisions D-2, D-9, D-10, D-11, OD-02, OD-03).
 *
 * Pure and total for inputs within the declared types (design §4.4.1, OD-07): type-valid input that
 * fails domain validation becomes a `CalcOutcome` error, never an exception and never a partial
 * result. Arguments outside the type contract (for example a non-iterable Appliance or Scenario
 * list, or a `null` Scenario element) are an accepted limit and may throw a `TypeError` (OD-07).
 * Nothing is rounded (39.4). Scenarios hold only overrides, never copied
 * Appliances (D-11), and every cost uses the single global tariff of the Settings (7.8).
 */
import type { Appliance, ApplianceId } from '../models/appliance';
import {
  isOutOfRange,
  type CalcOutcome,
  type ComparisonResult,
  type GuardedNumber,
  type InvalidInputError,
  type OutOfRangeResult,
  type ResultField,
} from '../models/calculation';
import type { ApplianceOverride, OverrideMap, Scenario } from '../models/scenario';
import type { FieldErrors } from '../models/validation-result';
import { isPlainObject, readOwn, validateAppliance, validateOverride } from '../validation';
import { checkCalculationSettings } from './calculation-settings';
import { calculateTotalEnergy, energyOf } from './energy';
import { guardCost, guardEnergy, multiplyGuarded, percentageChange, sumGuarded } from './guards';
import { applyOverrides } from './overrides';

/** Error key used when a failure has no Appliance id to name (same convention as OD-02). */
const UNKNOWN_KEY = '(unknown)';

const NOT_AN_OVERRIDE_MAP_MESSAGE =
  'Overrides must be an object whose keys are Appliance ids and whose values are overrides.';

/** The Baseline values shared by every comparison against the same data. */
interface PreparedBaseline {
  /** Validated Appliances, in list order. */
  readonly appliances: readonly Appliance[];
  readonly tariffPerKwh: number;
  readonly billingPeriodDays: number;
  readonly baselineEnergyKwh: GuardedNumber;
  readonly baselineEstimatedCost: GuardedNumber;
}

type OverrideCheck =
  | { readonly ok: true; readonly overrides: OverrideMap }
  | { readonly ok: false; readonly errors: ReadonlyMap<ApplianceId, FieldErrors> };

function energyOfAppliance(appliance: Appliance): GuardedNumber {
  return guardEnergy(energyOf(appliance), 'applianceEnergyKwh', { applianceId: appliance.id });
}

/**
 * Validates the Settings, then the Appliances, and computes the Baseline energy and cost once
 * (§5.4 steps 1, 2 and 4). Precedence follows OD-03: `invalidSettings`, then `invalidAppliances`.
 */
function prepareBaseline(
  appliances: readonly unknown[],
  settings: unknown
): CalcOutcome<PreparedBaseline> {
  const checkedSettings = checkCalculationSettings(settings);
  if (!checkedSettings.ok) {
    return { ok: false, error: { kind: 'invalidSettings', errors: checkedSettings.errors } };
  }
  const { tariffPerKwh, billingPeriodDays } = checkedSettings.value;
  const valid: Appliance[] = [];
  for (const candidate of appliances) {
    const checked = validateAppliance(candidate, { billingPeriodDays });
    if (checked.isValid) {
      valid.push(checked.value);
    }
  }
  // Builds the one `invalidAppliances` error exactly like the Energy_Calculator (never a partial
  // result, first duplicate wins, '(unknown)' for a non-string id) instead of repeating that logic.
  const totalEnergy = calculateTotalEnergy(appliances, billingPeriodDays);
  if (!totalEnergy.ok) {
    return totalEnergy;
  }
  const baselineEnergyKwh = sumGuarded(
    valid.map(energyOfAppliance),
    'baselineEnergyKwh',
    guardEnergy
  );
  return {
    ok: true,
    value: {
      appliances: valid,
      tariffPerKwh,
      billingPeriodDays,
      baselineEnergyKwh,
      baselineEstimatedCost: multiplyGuarded(
        baselineEnergyKwh,
        tariffPerKwh,
        'baselineEstimatedCost'
      ),
    },
  };
}

function hasOwn(record: Readonly<Record<string, unknown>>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/**
 * Validates every override that targets an existing Appliance (§5.3). Orphan keys are not read
 * and not validated (19.3). A candidate that is not a plain object cannot be keyed by an
 * Appliance id, so it is reported under `'(unknown)'`.
 */
function checkOverrides(baseline: PreparedBaseline, candidate: unknown): OverrideCheck {
  if (!isPlainObject(candidate)) {
    return {
      ok: false,
      errors: new Map([[UNKNOWN_KEY, { overrides: NOT_AN_OVERRIDE_MAP_MESSAGE }]]),
    };
  }
  const valid = new Map<ApplianceId, ApplianceOverride>();
  const errors = new Map<ApplianceId, FieldErrors>();
  for (const { id } of baseline.appliances) {
    if (hasOwn(candidate, id)) {
      const checked = validateOverride(readOwn(candidate, id), {
        billingPeriodDays: baseline.billingPeriodDays,
      });
      if (checked.isValid) {
        valid.set(id, checked.value);
      } else if (!errors.has(id)) {
        errors.set(id, checked.errors);
      }
    }
  }
  return errors.size > 0
    ? { ok: false, errors }
    : { ok: true, overrides: Object.fromEntries(valid) };
}

/** A dependent of an out-of-range operand is out of range with the root cause's limit (39.7). */
function dependentOutOfRange(operand: OutOfRangeResult, field: ResultField): OutOfRangeResult {
  return { kind: 'outOfRange', field, limit: operand.limit };
}

/**
 * `simulated − baseline` (D-9), guarded. An out-of-range operand (the simulated one first, as in
 * OD-03) makes the difference out of range (39.7). `guard` also turns `-0` into `0`.
 */
function differenceOf(
  simulated: GuardedNumber,
  baseline: GuardedNumber,
  field: ResultField,
  guard: typeof guardEnergy
): GuardedNumber {
  if (isOutOfRange(simulated)) {
    return dependentOutOfRange(simulated, field);
  }
  if (isOutOfRange(baseline)) {
    return dependentOutOfRange(baseline, field);
  }
  return guard(simulated - baseline, field);
}

/**
 * Saved value as the exact negation of a difference (16.11): `diff === 0 ? 0 : -diff`, so
 * `saved === -diff` holds with `===` and no `-0` appears. It is never recomputed as
 * `baseline − simulated`, which could differ in the last bit.
 */
function negateExactly(difference: GuardedNumber, field: ResultField): GuardedNumber {
  if (isOutOfRange(difference)) {
    return dependentOutOfRange(difference, field);
  }
  return difference === 0 ? 0 : -difference;
}

/**
 * Computes the ten fields of 16.12 for one validated override map (§5.4 steps 3–7).
 *
 * - Simulated energy: `Σ (isExcluded ? 0 : Appliance_Energy of the effective Appliance)`. An
 *   excluded Appliance counts 0 here only; its Baseline contribution is untouched (15.10).
 * - Simulated cost: `simulatedEnergy × tariff` (10.2, 7.8).
 * - Differences: `simulated − baseline`; saved: exact negation; percentages:
 *   `((simulated − baseline) / baseline) × 100`, `null` at a zero Baseline (D-10, 16.4).
 */
function simulate(baseline: PreparedBaseline, overrides: OverrideMap): ComparisonResult {
  const effective = applyOverrides(baseline.appliances, overrides);
  const simulatedEnergyKwh = sumGuarded(
    effective.map((appliance) => (appliance.isExcluded ? 0 : energyOfAppliance(appliance))),
    'simulatedEnergyKwh',
    guardEnergy
  );
  const simulatedEstimatedCost = multiplyGuarded(
    simulatedEnergyKwh,
    baseline.tariffPerKwh,
    'simulatedEstimatedCost'
  );
  const { baselineEnergyKwh, baselineEstimatedCost } = baseline;
  const energyDifferenceKwh = differenceOf(
    simulatedEnergyKwh,
    baselineEnergyKwh,
    'energyDifferenceKwh',
    guardEnergy
  );
  const costDifference = differenceOf(
    simulatedEstimatedCost,
    baselineEstimatedCost,
    'costDifference',
    guardCost
  );
  return {
    baselineEnergyKwh,
    simulatedEnergyKwh,
    energyDifferenceKwh,
    energySavedKwh: negateExactly(energyDifferenceKwh, 'energySavedKwh'),
    energyPercentageDifference: percentageChange(
      simulatedEnergyKwh,
      baselineEnergyKwh,
      'energyPercentageDifference'
    ),
    baselineEstimatedCost,
    simulatedEstimatedCost,
    costDifference,
    costSaved: negateExactly(costDifference, 'costSaved'),
    costPercentageDifference: percentageChange(
      simulatedEstimatedCost,
      baselineEstimatedCost,
      'costPercentageDifference'
    ),
  };
}

function invalidOverrides(errors: ReadonlyMap<ApplianceId, FieldErrors>): InvalidInputError {
  return { kind: 'invalidOverrides', overrideErrors: Object.fromEntries(errors) };
}

/**
 * Compares the Baseline with the Baseline plus one override set (§5.4; 16.4–16.7, 16.9, 16.11,
 * 16.12).
 *
 * Inputs are checked in this order and only the first failure is returned (OD-03): `settings`
 * (`invalidSettings`, only `tariffPerKwh` and `billingPeriodDays`, OD-04, OD-05), then every
 * Appliance (`invalidAppliances`), then every override that targets an existing Appliance
 * (`invalidOverrides`, keyed by Appliance id, 5.3). Orphan overrides are ignored (19.3).
 *
 * @param appliances - any values; usually the stored Appliances (the Baseline)
 * @param overrides - any value; usually a Scenario's `applianceOverrides` or the Working_Scenario's
 * @param settings - any value; usually the stored Electricity_Settings
 */
export function compareScenario(
  appliances: readonly unknown[],
  overrides: unknown,
  settings: unknown
): CalcOutcome<ComparisonResult> {
  const baseline = prepareBaseline(appliances, settings);
  if (!baseline.ok) {
    return baseline;
  }
  const checked = checkOverrides(baseline.value, overrides);
  if (!checked.ok) {
    return { ok: false, error: invalidOverrides(checked.errors) };
  }
  return { ok: true, value: simulate(baseline.value, checked.overrides) };
}

/**
 * Compares the Baseline with every Scenario (§4.2). Settings and Appliances are validated once
 * and the Baseline energy and cost are computed once; each Scenario then costs one override
 * validation and one simulation, with the same global tariff (7.8). The result for a Scenario
 * equals `compareScenario(appliances, scenario.applianceOverrides, settings)`.
 *
 * Errors: `invalidSettings`, then `invalidAppliances`, then `invalidOverrides` (OD-03). The
 * `invalidOverrides` error has no field that names the Scenario, so it is keyed by Appliance id
 * only, and when several Scenarios have an invalid override for the same Appliance the first
 * Scenario in list order wins (OD-02 convention). No partial result is returned.
 *
 * Scenario ids are expected to be unique (OD-02). If two Scenarios share an id, the first wins.
 * The record is built with own data properties, so an id such as `__proto__` cannot corrupt it.
 *
 * @param appliances - any values; usually the stored Appliances (the Baseline)
 * @param scenarios - the saved Scenarios; only their `id` and `applianceOverrides` are read
 * @param settings - any value; usually the stored Electricity_Settings
 */
export function compareScenarios(
  appliances: readonly unknown[],
  scenarios: readonly Scenario[],
  settings: unknown
): CalcOutcome<{
  readonly baseline: Pick<ComparisonResult, 'baselineEnergyKwh' | 'baselineEstimatedCost'>;
  readonly byScenarioId: Readonly<Record<string, ComparisonResult>>;
}> {
  const prepared = prepareBaseline(appliances, settings);
  if (!prepared.ok) {
    return prepared;
  }
  const baseline = prepared.value;
  const results = new Map<string, ComparisonResult>();
  const errors = new Map<ApplianceId, FieldErrors>();
  for (const scenario of scenarios) {
    const checked = checkOverrides(baseline, scenario.applianceOverrides);
    if (!checked.ok) {
      for (const [id, fieldErrors] of checked.errors) {
        if (!errors.has(id)) {
          errors.set(id, fieldErrors);
        }
      }
    } else if (!results.has(scenario.id)) {
      results.set(scenario.id, simulate(baseline, checked.overrides));
    }
  }
  if (errors.size > 0) {
    return { ok: false, error: invalidOverrides(errors) };
  }
  return {
    ok: true,
    value: {
      baseline: {
        baselineEnergyKwh: baseline.baselineEnergyKwh,
        baselineEstimatedCost: baseline.baselineEstimatedCost,
      },
      byScenarioId: Object.fromEntries(results),
    },
  };
}
