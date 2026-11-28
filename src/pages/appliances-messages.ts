export const APPLIANCES_PAGE_TITLE = 'Appliances';

/** Announcement wording is proposed, not fixed by the spec (see the Task 24.1 report). */
export const APPLIANCE_ADDED_MESSAGE = 'Appliance added.';
export const APPLIANCE_UPDATED_MESSAGE = 'Appliance updated.';
export const APPLIANCE_DELETED_MESSAGE = 'Appliance deleted.';
export const APPLIANCE_DUPLICATED_MESSAGE = 'Appliance duplicated.';
export const APPLIANCE_NOT_FOUND_MESSAGE = 'That appliance no longer exists.';

export function fieldsNeedAttentionMessage(count: number): string {
  return count === 1 ? '1 field needs attention' : `${count} fields need attention`;
}
