import { useContext, useEffect, useRef } from 'react';
import { Button } from '@/components/shared/button';
import { PageHeading } from '@/components/shared/page-heading';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { AnnouncerContext } from '@/hooks/use-announcer';

export const RECOVERY_SCREEN_HEADING = 'Saved data could not be read';
export const RECOVERY_SCREEN_TITLE = 'Saved data could not be read — PlugWise';
/** 21.6, 21.10: what happened to the saved data. */
export const RECOVERY_SCREEN_EXPLANATION =
  'Saved data could not be read and could not be backed up, so it was left in place.';
/** 21.10, 21.11: what loading Demo Data does in this session. */
export const RECOVERY_SCREEN_DEMO_NOTICE =
  'If you load Demo Data, it exists in memory only and will not be saved in this session.';
export const LOAD_DEMO_DATA_LABEL = 'Load Demo Data';

export interface RecoveryScreenProps {
  /**
   * Called when "Load Demo Data" is activated. That activation is the explicit confirmation (no
   * dialog). The caller (Task 22.3 wiring) calls `startLockedSession()` and switches to the locked
   * app; components may not import services.
   */
  onLoadDemoData: () => void;
}

/**
 * Separate full page for unreadable saved data that could not be backed up (D-22). It is rendered
 * instead of `AppShell`: it has its own `main`, no navigation, no export action and no dialog. It
 * reads and writes neither storage nor the URL hash. The explanation is announced once assertively
 * when a `LiveAnnouncer` is present (33.8); without one the screen still renders.
 */
export function RecoveryScreen({ onLoadDemoData }: RecoveryScreenProps) {
  const announce = useContext(AnnouncerContext);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasAnnounced = useRef(false);
  const hasActivated = useRef(false);
  useDocumentTitle(RECOVERY_SCREEN_TITLE);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (announce === null || hasAnnounced.current) return;
    hasAnnounced.current = true;
    announce(`${RECOVERY_SCREEN_EXPLANATION} ${RECOVERY_SCREEN_DEMO_NOTICE}`, 'assertive');
    return () => {
      // StrictMode's simulated unmount cancels the announcer's pending message, so re-arm.
      hasAnnounced.current = false;
    };
  }, [announce]);

  const handleLoadDemoData = () => {
    if (hasActivated.current) return;
    hasActivated.current = true;
    onLoadDemoData();
  };

  return (
    <main id="main-content" className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
      <PageHeading ref={headingRef} title={RECOVERY_SCREEN_HEADING} />
      <p>{RECOVERY_SCREEN_EXPLANATION}</p>
      <p>{RECOVERY_SCREEN_DEMO_NOTICE}</p>
      <div>
        <Button variant="primary" onClick={handleLoadDemoData}>
          {LOAD_DEMO_DATA_LABEL}
        </Button>
      </div>
    </main>
  );
}
