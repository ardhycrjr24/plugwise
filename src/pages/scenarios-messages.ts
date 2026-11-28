export const SCENARIOS_PAGE_TITLE = 'Scenarios';

/** Fixed by the spec as control names (17.1, 15.17, 17.4, 17.5). */
export const CREATE_SCENARIO_LABEL = 'Create scenario';
export const OPEN_IN_SIMULATOR_LABEL = 'Open in Simulator';
export const RENAME_SCENARIO_LABEL = 'Rename';
export const DELETE_SCENARIO_LABEL = 'Delete';
export const COMPARE_LABEL = 'Compare';

export function openInSimulatorName(scenarioName: string): string {
  return `${OPEN_IN_SIMULATOR_LABEL}: ${scenarioName}`;
}
export function renameScenarioName(scenarioName: string): string {
  return `${RENAME_SCENARIO_LABEL} ${scenarioName}`;
}
export function deleteScenarioName(scenarioName: string): string {
  return `${DELETE_SCENARIO_LABEL} ${scenarioName}`;
}
export function compareScenarioName(scenarioName: string): string {
  return `${COMPARE_LABEL} ${scenarioName}`;
}

/** Wording below is proposed, not fixed by the spec (see the Task 27.1 report). */
export const SAVED_SCENARIOS_HEADING = 'Saved scenarios';
export const COMPARE_HEADING = 'Compare scenarios';
export const SCENARIOS_HINT =
  'Save usage plans from the Simulator, then compare them with your baseline. Your saved appliances are not changed.';
export const NO_SCENARIOS_MESSAGE = 'No scenarios are saved.';
export const NO_SCENARIOS_HINT =
  'Create a scenario, then open it in the Simulator to set its usage.';
export const NO_SCENARIOS_TO_COMPARE_MESSAGE = 'No scenarios exist to compare.';
export const SELECT_SCENARIO_PROMPT =
  'Select a scenario with its Compare checkbox to compare it with the baseline.';
export const COMPARISON_TABLE_LABEL = 'Scenario comparison';
export const COMPARISON_TABLE_CAPTION =
  'Estimated energy and cost of the baseline and each selected scenario';
export const CREATED_TERM = 'Created';
export const TOTAL_TERM = 'Estimated total';
export const ENERGY_CHANGE_TERM = 'Change in estimated energy';
export const COST_CHANGE_TERM = 'Change in estimated cost';
export const BASELINE_NO_DIFFERENCE_TEXT = 'Not applicable to the baseline';

export const CREATE_DIALOG_TITLE = 'Create scenario';
export const RENAME_DIALOG_TITLE = 'Rename scenario';
export const RENAME_DIALOG_SUBMIT_LABEL = 'Rename scenario';
export const DELETE_DIALOG_TITLE = 'Delete scenario';
export const DELETE_DIALOG_CONFIRM_LABEL = 'Delete scenario';

/** Announcements. */
export const SCENARIO_CREATED_MESSAGE = 'Scenario created.';
export const SCENARIO_RENAMED_MESSAGE = 'Scenario renamed.';
export const SCENARIO_DELETED_MESSAGE = 'Scenario deleted.';
export function addedToComparisonMessage(scenarioName: string): string {
  return `${scenarioName} added to the comparison.`;
}
export function removedFromComparisonMessage(scenarioName: string): string {
  return `${scenarioName} removed from the comparison.`;
}
