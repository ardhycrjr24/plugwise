export const SIMULATOR_PAGE_TITLE = 'Simulator';

/** Fixed by the spec (16.10, 15.12, D-17). */
export const FIX_INPUTS_TO_COMPARE_MESSAGE = 'Fix the highlighted inputs to see the comparison.';
export const FIX_INPUTS_BEFORE_SAVING_TEXT = 'Fix the highlighted inputs before saving.';
/**
 * Recorded verbatim in design §8.2 and §10.6 (OD-20). It is Indonesian while every other UI
 * string is English; kept as the owner wrote it until the owner decides otherwise.
 */
export const COMPARISON_UNAVAILABLE_NOTICE =
  'Perhitungan belum dapat dilakukan. Periksa kembali data dan pengaturan Anda.';

/** Fixed by the spec as control names (15.7, 15.8, 15.12, 15.15). */
export const RESET_SIMULATION_LABEL = 'Reset simulation';
export const SAVE_AS_NEW_SCENARIO_LABEL = 'Save as new scenario';
export const INCLUDE_IN_SIMULATION_LABEL = 'Include in simulation';

export function updateScenarioLabel(scenarioName: string): string {
  return `Update scenario "${scenarioName}"`;
}

/** Wording below is proposed, not fixed by the spec (see the Task 26.1 report). */
export const APPLIANCE_USAGE_HEADING = 'Appliance usage';
export const COMPARISON_HEADING = 'Estimated comparison';
export const ACTIONS_HEADING = 'Simulation actions';
export const SIMULATOR_HINT =
  'Change usage below to compare it with your saved appliances. Your saved appliances are not changed.';
export const NO_APPLIANCES_HINT = 'Add an appliance to simulate usage changes.';
export const SAVE_DIALOG_TITLE = 'Save as new scenario';
export const SAVE_DIALOG_SUBMIT_LABEL = 'Save scenario';
export const UPDATE_DIALOG_TITLE = 'Update scenario';
export const UPDATE_DIALOG_CONFIRM_LABEL = 'Update scenario';
export const SCENARIO_NAME_LABEL = 'Scenario name';
export const SCENARIO_DESCRIPTION_LABEL = 'Description (optional)';
export const ENERGY_CARD_TITLE = 'Estimated energy (kWh)';
export const COST_CARD_TITLE = 'Estimated cost';
export const PERCENTAGE_TERM = 'Estimated percentage change';
export const BASELINE_TERM = 'Baseline';
export const SIMULATED_TERM = 'Simulated';
export const DIFFERENCE_TERM = 'Difference';
export const SAVED_TERM = 'Change in estimate';

/** Announcements, proposed wording. */
export const SIMULATION_RESET_MESSAGE = 'Simulation reset.';
export const SCENARIO_SAVED_MESSAGE = 'Scenario saved.';
export const SCENARIO_UPDATED_MESSAGE = 'Scenario updated.';
export const SCENARIO_NOT_FOUND_MESSAGE = 'That scenario no longer exists.';
export const COMPARISON_UPDATED_MESSAGE = 'Comparison updated.';
/** Differs from the visible text so the live region never duplicates it. */
export const COMPARISON_HIDDEN_ANNOUNCEMENT = 'Comparison hidden until the inputs are fixed.';
export const COMPARISON_UNAVAILABLE_ANNOUNCEMENT = 'The comparison is unavailable.';
