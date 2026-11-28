import { MAX_APPLIANCES, MAX_SCENARIOS } from '@/domain/models/limits';

/** Shown when 200 Appliances are stored (1.9, 4.6, D-14). */
export const APPLIANCE_LIMIT_MESSAGE = `You can store at most ${MAX_APPLIANCES} appliances. Delete one to add another.`;

/** Shown when 50 Scenarios are saved (17.13, D-14). */
export const SCENARIO_LIMIT_MESSAGE = `You can save at most ${MAX_SCENARIOS} scenarios. Delete one to create another.`;

/** Next to the save controls while any Simulator input is invalid (15.12, design §5.6). */
export const FIX_INPUTS_BEFORE_SAVING_MESSAGE = 'Fix the highlighted inputs before saving.';

/** The comparison could not be calculated, so it cannot be saved (design §6.3, OD-20). */
export const COMPARISON_UNAVAILABLE_MESSAGE =
  'The comparison cannot be calculated, so it cannot be saved.';

/** 20.5 / design §7.6: persistent warning while writes fail; announced assertively once (33.8). */
export const PERSISTENCE_WARNING_MESSAGE =
  'Changes are not being saved in this browser. Export your data to keep a copy.';
/** 20.5 when this tab holds no valid data to export (`canExport` false): no export sentence. Wording proposed (Task 28.1). */
export const PERSISTENCE_WARNING_NO_EXPORT_MESSAGE = 'Changes are not being saved in this browser.';
/** 40.3 / design §7.10: conflict banner text; announced assertively once (40.9). */
export const CROSS_TAB_CONFLICT_MESSAGE =
  'Data was changed in another tab. Your changes in this tab are not saved.';
/** 40.4 / 40.5 when this tab holds no valid data to export. */
export const BACKUP_FAILED_MESSAGE = 'Saved data could not be backed up, so it was left in place.';
/** 40.4 / 40.5 when this tab's data is valid (`canExport`). */
export const BACKUP_FAILED_EXPORT_MESSAGE = `${BACKUP_FAILED_MESSAGE} Export your data to keep a copy.`;
/** 21.10: shown and announced (assertive, once) in a Session_Lock after "Load Demo Data". */
export const LOCKED_SESSION_MESSAGE =
  'Saved data could not be read and was left in place. Changes in this session are not saved and will be lost when the session ends unless you export your data.';
/** 21.4: the unreadable stored value was backed up; the message stays until dismissed. */
export const UNREADABLE_DATA_BACKED_UP_MESSAGE =
  'Some saved data could not be read. A backup copy was kept in this browser.';

/**
 * The boot notices the shell can show. Structurally identical to `BootNotice` in
 * `src/services/bootstrap.ts`, which components may not import (design 2.1).
 */
export type ShellNotice = 'unreadableDataBackedUp' | 'storageUnavailable';

/** Result of a confirmed replace when storage could not be read: nothing was verified or replaced. */
export const REPLACE_UNAVAILABLE_MESSAGE =
  'Saved data could not be verified. Nothing was replaced.';
