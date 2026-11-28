import type { BillingPeriodConflict } from '@/domain/calculations';

export const SETTINGS_PAGE_TITLE = 'Settings';

/** Task 25.1 / design §10.5 (DP-34, A-49): visible in the form and announced politely. */
export const SETTINGS_SAVED_MESSAGE = 'Settings saved.';

/** 20.6: the Settings page states where data lives. Wording is proposed (Task 25.1 report). */
export const STORAGE_NOTICE_TEXT =
  'Your data is stored only in this browser on this device. It is not backed up remotely.';

/** Announced politely after "Confirm tariff" (7.13). Wording is proposed (Task 25.1 report). */
export const TARIFF_CONFIRMED_MESSAGE = 'Tariff confirmed.';

export const EXAMPLE_TARIFF_STATUS = 'Example tariff';
export const USER_TARIFF_STATUS = 'Your tariff';

/**
 * 8.5, A-2: names each affected Appliance and Scenario. The wording is proposed; the spec fixes
 * only what it names and where it appears (Task 25.1 report).
 */
export function billingPeriodTooShortMessage(conflict: BillingPeriodConflict): string {
  const parts = ['This billing period is shorter than the days already used.'];
  if (conflict.appliances.length > 0) {
    const names = conflict.appliances
      .map(({ name, daysPerPeriod }) => `${name} (${daysPerPeriod} days)`)
      .join(', ');
    parts.push(`Affected appliances: ${names}.`);
  }
  if (conflict.scenarios.length > 0) {
    parts.push(`Affected scenarios: ${conflict.scenarios.map(({ name }) => name).join(', ')}.`);
  }
  parts.push('Choose a longer billing period or lower those days first.');
  return parts.join(' ');
}

/** Task 28.1 / design §7.7–§7.9. Wording not fixed by the spec is proposed (Task 28.1 report). */
export const YOUR_DATA_HEADING = 'Your data';
export const EXPORT_BUTTON_LABEL = 'Export';
export const EXPORT_FIRST_LABEL = 'Export current data first';
export const IMPORT_FIELD_LABEL = 'Import data';
export const IMPORT_HELP_TEXT =
  'Choose a PlugWise export file (.json). The file is checked before anything changes.';
export const RESET_BUTTON_LABEL = 'Reset demo data';
/** 22.7, design §7.7. */
export const EXPORT_FAILED_MESSAGE = 'Export failed. Your data was not changed.';
export const EXPORT_UNAVAILABLE_MESSAGE =
  'Your current data cannot be exported because it did not pass the data check.';
/** 21.11(ii), D-26: appended to the import and reset success messages in a Session_Lock only. */
export const LOCKED_CHANGE_NOT_SAVED_MESSAGE =
  'This change is not saved and will be lost when the session ends unless you export your data.';
/** 21.11(iii), D-26: added to both Confirmation_Dialogs in a Session_Lock only. */
export const LOCKED_RESULT_NOT_SAVED_MESSAGE = 'The result will not be saved in this session.';
export const IMPORT_DIALOG_TITLE = 'Replace all data?';
export const IMPORT_CONFIRM_LABEL = 'Replace my data';
export const RESET_DIALOG_TITLE = 'Reset to Demo Data?';
export const RESET_CONFIRM_LABEL = 'Reset to demo data';
/** 26.7, design §7.9. */
export const RESET_SUCCESS_MESSAGE = 'Demo data loaded.';

function countText(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** 24.3: the counts equal the record counts in the file. */
export function importSuccessMessage(applianceCount: number, scenarioCount: number): string {
  return `Import complete: ${countText(applianceCount, 'appliance', 'appliances')} and ${countText(scenarioCount, 'scenario', 'scenarios')} imported.`;
}

/** 24.1, A-35: what the file holds, shown in the Confirmation_Dialog. */
export function importContentsText(applianceCount: number, scenarioCount: number): string {
  return `${countText(applianceCount, 'appliance', 'appliances')} and ${countText(scenarioCount, 'scenario', 'scenarios')}`;
}

export function exportSuccessMessage(fileName: string): string {
  return `Data exported as ${fileName}.`;
}

/** Success message, plus the 21.11(ii) text in a Session_Lock. */
export function withLockedNotice(message: string, isSessionLocked: boolean): string {
  return isSessionLocked ? `${message} ${LOCKED_CHANGE_NOT_SAVED_MESSAGE}` : message;
}

export function importIssueText(path: string, message: string): string {
  return `${path}: ${message}`;
}

export function moreImportIssuesText(hiddenCount: number): string {
  return `and ${hiddenCount} more`;
}
