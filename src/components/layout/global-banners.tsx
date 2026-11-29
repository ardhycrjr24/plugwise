import { useEffect, useRef, useState } from 'react';
import {
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  PERSISTENCE_WARNING_NO_EXPORT_MESSAGE,
  UNREADABLE_DATA_BACKED_UP_MESSAGE,
  type ShellNotice,
  useCanExport,
  usePersistenceStatus,
  useSessionLocked,
} from '@/app/hooks';
import { Banner } from '@/components/shared/banner';
import { Button } from '@/components/shared/button';
import { useAnnouncer } from '@/hooks/use-announcer';
import { CrossTabConflictBanner } from './cross-tab-conflict-banner';
import { PageContainer } from './page-container';

export interface GlobalBannersProps {
  /** The "Export" action; the export itself lives outside the shell. */
  onExport: () => void;
  /** Notices from bootstrap (Task 22.3 supplies them). Only `unreadableDataBackedUp` shows here. */
  notices?: readonly ShellNotice[];
  /**
   * Called when the user dismisses a notice. When given, the parent owns the state and removes the
   * notice from `notices`; when omitted, this component remembers the dismissal itself.
   */
  onDismissNotice?: (notice: ShellNotice) => void;
}

interface UnreadableDataBannerProps {
  onDismiss: () => void;
}

/** 21.4: dismissible, announced once assertively (design §11.5) when it first appears. */
function UnreadableDataBanner({ onDismiss }: UnreadableDataBannerProps) {
  const announce = useAnnouncer();
  const hasAnnounced = useRef(false);

  useEffect(() => {
    if (hasAnnounced.current) return;
    // The announcement is deferred to a microtask and cancelled by the cleanup. StrictMode's
    // simulated unmount of the whole tree makes `LiveAnnouncer` drop messages queued by the first
    // effect run, while a banner mounted later is replayed without that. Deferring means the
    // replayed run is the only one that announces, so exactly one message results either way.
    let isCancelled = false;
    queueMicrotask(() => {
      if (isCancelled) return;
      hasAnnounced.current = true;
      announce(UNREADABLE_DATA_BACKED_UP_MESSAGE, 'assertive');
    });
    return () => {
      isCancelled = true;
    };
  }, [announce]);

  return (
    <Banner tone="info" onDismiss={onDismiss} dismissLabel="Dismiss notice">
      <p>{UNREADABLE_DATA_BACKED_UP_MESSAGE}</p>
    </Banner>
  );
}

/**
 * Notifications region (design §11.2), in normal flow so banners never cover focused content.
 *
 * Announcements: `CrossTabConflictBanner` runs `usePersistenceAnnouncements`, which already
 * announces the 20.5 warning, the conflict and the backup failure. This component announces only
 * the 21.10 message, which that hook does not cover, and never mounts the hook itself.
 *
 * The 21.4 unreadable-data banner is announced here (assertive, once, on mount);
 * `announcementForExternalLoad('unreadableDataBackedUp')` stays `null` so nothing announces it twice.
 *
 * Not handled here: the 40.2 cross-tab notice, which reaches the application through
 * `usePersistenceHostBinding`.
 */
export function GlobalBanners({ onExport, notices = [], onDismissNotice }: GlobalBannersProps) {
  const [isLocallyDismissed, setIsLocallyDismissed] = useState(false);
  const status = usePersistenceStatus();
  const isLocked = useSessionLocked();
  const canExportData = useCanExport();
  const announce = useAnnouncer();
  const hasAnnouncedLock = useRef(false);

  useEffect(() => {
    // The ref survives StrictMode's effect replay, so the message is announced once (21.10).
    if (!isLocked || hasAnnouncedLock.current) return;
    hasAnnouncedLock.current = true;
    announce(LOCKED_SESSION_MESSAGE, 'assertive');
  }, [isLocked, announce]);

  // 20.5 / 20.8: follows the controller status, so only a later successful write removes it. A
  // Session_Lock never writes, so the warning stays for the whole locked session (21.11).
  const isWarningShown = isLocked || (status !== null && status.status !== 'ok');

  const isUnreadableShown =
    notices.includes('unreadableDataBackedUp') &&
    (onDismissNotice !== undefined || !isLocallyDismissed);
  const dismissUnreadable = () => {
    if (onDismissNotice === undefined) {
      setIsLocallyDismissed(true);
    } else {
      onDismissNotice('unreadableDataBackedUp');
    }
  };

  return (
    <PageContainer
      as="section"
      aria-label="Notifications"
      className="flex flex-col gap-2 pt-4 empty:hidden"
    >
      {isUnreadableShown && <UnreadableDataBanner onDismiss={dismissUnreadable} />}
      {isWarningShown && (
        <Banner
          tone="warning"
          persistent
          actions={canExportData ? <Button onClick={onExport}>Export</Button> : undefined}
        >
          <p>
            {canExportData ? PERSISTENCE_WARNING_MESSAGE : PERSISTENCE_WARNING_NO_EXPORT_MESSAGE}
          </p>
        </Banner>
      )}
      {isLocked && (
        <Banner tone="warning" persistent>
          <p>{LOCKED_SESSION_MESSAGE}</p>
        </Banner>
      )}
      <CrossTabConflictBanner onExport={onExport} />
    </PageContainer>
  );
}
