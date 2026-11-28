/** LocalStorage keys (design §7.2, DP-13, D-18). These are the only keys PlugWise uses. */

/** The JSON Application_Snapshot. */
export const SNAPSHOT_STORAGE_KEY = 'plugwise:snapshot';

/** Raw copy of the last unreadable snapshot value. One slot, never deleted automatically (21.9). */
export const SNAPSHOT_BACKUP_STORAGE_KEY = 'plugwise:snapshot-backup';
