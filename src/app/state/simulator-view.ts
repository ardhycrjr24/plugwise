import { compareScenario, compareScenarios } from '@/domain/calculations';
import type { ComparisonResult, InvalidInputError } from '@/domain/models/calculation';

import type { AppState } from './app-state';

/**
 * What the Simulator comparison area and save controls may show (design §6.3, D-17, OD-20).
 *
 * - `invalidInputs`: some working input is invalid. Only the Baseline totals are carried, so a
 *   component cannot render a stale simulated value (15.12, 16.10). Saving is not allowed.
 * - `unavailable`: no comparison can be shown because the calculation failed. Only the error is
 *   carried, with no simulation value. Saving is not allowed.
 * - `ready`: the calculation succeeded. This is the only state where saving is allowed.
 */
export type SimulatorView =
  | {
      readonly kind: 'invalidInputs';
      readonly baseline: Pick<ComparisonResult, 'baselineEnergyKwh' | 'baselineEstimatedCost'>;
      readonly canSave: false;
    }
  | {
      readonly kind: 'unavailable';
      readonly error: InvalidInputError;
      readonly canSave: false;
    }
  | {
      readonly kind: 'ready';
      readonly comparison: ComparisonResult;
      readonly canSave: true;
    };

/**
 * Derives the Simulator view from `data` and `working` (design §6.3, OD-20).
 *
 * While `working.invalidInputs` has any entry, the Baseline (which ignores overrides on purpose)
 * decides: its totals give `invalidInputs`, and its failure gives `unavailable`. Otherwise the
 * same `compareScenario` the Comparison_View uses (18.5) gives `ready` on success and
 * `unavailable` on failure. `ready` is never built from a failed outcome. No energy or cost is
 * computed here.
 *
 * @param state - the parts of the application state the view depends on
 */
export function selectSimulatorView(state: Pick<AppState, 'data' | 'working'>): SimulatorView {
  const { data, working } = state;

  if (hasInvalidInputs(working.invalidInputs)) {
    const baselineOutcome = compareScenarios(data.appliances, [], data.settings);
    if (baselineOutcome.ok) {
      return { kind: 'invalidInputs', baseline: baselineOutcome.value.baseline, canSave: false };
    }
    return { kind: 'unavailable', error: baselineOutcome.error, canSave: false };
  }

  const outcome = compareScenario(data.appliances, working.overrides, data.settings);
  if (outcome.ok) {
    return { kind: 'ready', comparison: outcome.value, canSave: true };
  }
  return { kind: 'unavailable', error: outcome.error, canSave: false };
}

function hasInvalidInputs(invalidInputs: AppState['working']['invalidInputs']): boolean {
  return Object.values(invalidInputs).some((fields) => Object.keys(fields).length > 0);
}
