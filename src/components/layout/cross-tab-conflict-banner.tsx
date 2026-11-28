import { useCallback, useState } from 'react';
import {
  BACKUP_FAILED_EXPORT_MESSAGE,
  BACKUP_FAILED_MESSAGE,
  CROSS_TAB_CONFLICT_MESSAGE,
  REPLACE_UNAVAILABLE_MESSAGE,
  useCanExport,
  usePersistenceActions,
  usePersistenceAnnouncements,
  usePersistenceStatus,
  useSessionLocked,
  type Announce,
  type PersistenceActions,
  type ReplaceOutcome,
} from '@/app/hooks';
import { Banner } from '@/components/shared/banner';
import { Button } from '@/components/shared/button';
import { useAnnouncer } from '@/hooks/use-announcer';
import { ReplaceSavedDataDialog } from './replace-saved-data-dialog';

export interface CrossTabConflictBannerProps {
  /** The export action offered after a backup failure, only while `canExport` is true (D-26). */
  onExport: () => void;
}

/**
 * Persistent banner of a Cross_Tab_Conflict (40.3, 40.4, 40.5, 40.9). Renders nothing outside a
 * conflict, in a Session_Lock, or without a controller (40.11). Mount it once: it also runs
 * `usePersistenceAnnouncements`, which announces the conflict and the backup-failure text once each
 * and the 20.5 persistence warning, so no other component may run that hook.
 */
export function CrossTabConflictBanner({ onExport }: CrossTabConflictBannerProps) {
  const announce = useAnnouncer();
  const status = usePersistenceStatus();
  const actions = usePersistenceActions();
  const isLocked = useSessionLocked();
  // A Session_Lock stays silent here (40.11); its 21.10 message is announced by `GlobalBanners`.
  // A session without a controller (21.7) is not locked: it still announces the 20.5 warning.
  const announceUnlessLocked = useCallback<typeof announce>(
    (message, politeness) => {
      if (!isLocked) announce(message, politeness);
    },
    [announce, isLocked]
  );
  usePersistenceAnnouncements(announceUnlessLocked);
  const conflict = status?.conflict ?? null;
  if (actions === null || conflict === null) return null;
  return (
    <ConflictBannerContent
      actions={actions}
      isBackupFailed={conflict.notice === 'backupFailed'}
      announce={announce}
      onExport={onExport}
    />
  );
}

interface ConflictBannerContentProps {
  actions: PersistenceActions;
  isBackupFailed: boolean;
  announce: Announce;
  onExport: () => void;
}

/** Mounted only during a conflict, so its local state ends with the conflict. */
function ConflictBannerContent({
  actions,
  isBackupFailed,
  announce,
  onExport,
}: ConflictBannerContentProps) {
  const canExportData = useCanExport();
  const [isReplaceDialogOpen, setIsReplaceDialogOpen] = useState(false);
  // Storage could not be read, so the replace did nothing and the controller state shows no change.
  const [isReplaceUnavailable, setIsReplaceUnavailable] = useState(false);
  const handleReplaceClose = (outcome?: ReplaceOutcome) => {
    setIsReplaceDialogOpen(false);
    if (outcome?.ok === false && outcome.reason === 'unavailable') {
      setIsReplaceUnavailable(true);
      // Announced from the event handler, so each occurrence is announced exactly once.
      announce(REPLACE_UNAVAILABLE_MESSAGE, 'assertive');
    }
  };
  return (
    <section aria-label="Data changed in another tab">
      <Banner
        tone="warning"
        persistent
        actions={
          <>
            <Button
              onClick={() => {
                setIsReplaceUnavailable(false);
                actions.loadLatest();
              }}
            >
              Load latest data
            </Button>
            <Button
              onClick={() => {
                setIsReplaceUnavailable(false);
                setIsReplaceDialogOpen(true);
              }}
            >
              Replace saved data with this tab&apos;s version
            </Button>
            {isBackupFailed && canExportData && <Button onClick={onExport}>Export data</Button>}
          </>
        }
      >
        <p>{CROSS_TAB_CONFLICT_MESSAGE}</p>
        {isBackupFailed && (
          <p>{canExportData ? BACKUP_FAILED_EXPORT_MESSAGE : BACKUP_FAILED_MESSAGE}</p>
        )}
        {isReplaceUnavailable && <p>{REPLACE_UNAVAILABLE_MESSAGE}</p>}
      </Banner>
      {isReplaceDialogOpen && <ReplaceSavedDataDialog onClose={handleReplaceClose} />}
    </section>
  );
}
