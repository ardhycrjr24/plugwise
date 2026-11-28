import { useEffect, useRef } from 'react';
import { canExport } from '@/domain/serialization/snapshot';
import {
  UPDATED_IN_ANOTHER_TAB_MESSAGE,
  type ExternalLoadNotice,
} from '@/services/persistence-controller';
import { PersistedDataContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';
import {
  BACKUP_FAILED_EXPORT_MESSAGE,
  BACKUP_FAILED_MESSAGE,
  CROSS_TAB_CONFLICT_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  PERSISTENCE_WARNING_NO_EXPORT_MESSAGE,
} from './messages';
import { usePersistenceStatus } from './use-persistence-status';
export type AnnouncePoliteness = 'polite' | 'assertive';
/**
 * The contract of the `LiveAnnouncer` (design §11.5): `announce(message, politeness)`. The
 * LiveAnnouncer component is built in a later task, so this hook takes the function as a parameter.
 */
export type Announce = (message: string, politeness: AnnouncePoliteness) => void;
export interface Announcement {
  readonly message: string;
  readonly politeness: AnnouncePoliteness;
}
/**
 * The announcement for a message the controller asked the shell to show after an external load.
 * `'unreadableDataBackedUp'` returns `null`: the design fixes no text for the 21.4 message yet.
 */
export function announcementForExternalLoad(notice: ExternalLoadNotice): Announcement | null {
  switch (notice) {
    case 'updatedInAnotherTab':
      return { message: UPDATED_IN_ANOTHER_TAB_MESSAGE, politeness: 'polite' };
    case 'unreadableDataBackedUp':
      return null;
  }
}
/**
 * Announces the controller's messages once each (design §11.5; 33.8, 40.9):
 * - the persistence warning when the status becomes `'failing'` or `'unavailable'` (assertive);
 * - the conflict banner text when a Cross_Tab_Conflict begins (assertive);
 * - the backup-failure message when `conflict.notice` becomes `'backupFailed'` (assertive).
 *
 * Previous values are kept in refs, so unrelated re-renders announce nothing again. StrictMode's
 * simulated unmount resets them, because it also cancels the announcer's pending message. Without a status store (locked session, no controller) nothing is announced.
 */
export function usePersistenceAnnouncements(announce: Announce): void {
  const status = usePersistenceStatus();
  const { data } = useRequiredContext(PersistedDataContext, 'usePersistenceAnnouncements');
  const isWarning = status !== null && status.status !== 'ok';
  const hasConflict = status?.conflict != null;
  const isBackupFailed = status?.conflict?.notice === 'backupFailed';
  const announced = useRef({ isWarning: false, hasConflict: false, isBackupFailed: false });
  useEffect(
    () => () => {
      // StrictMode's simulated unmount makes `LiveAnnouncer` cancel the message announced by the
      // first effect run (the warning of a failed startup), so the replayed run must announce it
      // again. A real unmount discards the refs anyway.
      announced.current = { isWarning: false, hasConflict: false, isBackupFailed: false };
    },
    []
  );
  useEffect(() => {
    const before = announced.current;
    announced.current = { isWarning, hasConflict, isBackupFailed };
    if (isWarning && !before.isWarning) {
      announce(
        canExport(data) ? PERSISTENCE_WARNING_MESSAGE : PERSISTENCE_WARNING_NO_EXPORT_MESSAGE,
        'assertive'
      );
    }
    if (hasConflict && !before.hasConflict) announce(CROSS_TAB_CONFLICT_MESSAGE, 'assertive');
    if (isBackupFailed && !before.isBackupFailed) {
      announce(canExport(data) ? BACKUP_FAILED_EXPORT_MESSAGE : BACKUP_FAILED_MESSAGE, 'assertive');
    }
  }, [announce, data, isWarning, hasConflict, isBackupFailed]);
}
