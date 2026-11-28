import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { AppStateProvider, UNAVAILABLE_PERSISTENCE_STORE } from '@/app/contexts';
import {
  ExportEnvironmentContext,
  type ExportEnvironment,
} from '@/app/contexts/export-environment';
import type { PersistenceStatusStore } from '@/app/contexts';
import type { SessionPersistence } from '@/app/contexts/session-persistence';
import {
  announcementForExternalLoad,
  usePersistenceHostBinding,
  usePersistenceSync,
  useExportData,
  usePersistenceWindowListeners,
  type ShellNotice,
} from '@/app/hooks';
import type { AppDeps } from '@/app/boot-app';
import type { LateBoundPersistenceHost } from '@/app/persistence-host';
import type { AppState } from '@/app/state/app-state';
import { AppShell } from '@/components/layout/app-shell';
import { RecoveryScreen } from '@/components/layout/recovery-screen';
import { RouteOutlet } from '@/components/layout/route-outlet';
import { Banner } from '@/components/shared/banner';
import { RootErrorBoundary } from '@/components/shared/error-boundary';
import { LiveAnnouncer } from '@/components/shared/live-announcer';
import { useAnnouncer } from '@/hooks/use-announcer';
import { EXPORT_FAILED_MESSAGE, exportSuccessMessage } from '@/pages/settings-messages';
import type { BootResult } from '@/services/bootstrap';
import { downloadTextFile } from '@/services/export-download';
import { logError } from '@/services/log-error';
import { startLockedSession } from '@/services/locked-session';
import {
  UPDATED_IN_ANOTHER_TAB_MESSAGE,
  type ExternalLoadNotice,
} from '@/services/persistence-controller';
export interface AppProps {
  /** The result of `bootstrap`, which ran before the first render. */
  boot: BootResult;
  deps: AppDeps;
}
interface NormalSessionEffectsProps {
  session: SessionPersistence;
  host: LateBoundPersistenceHost;
  onNotice: (notice: ExternalLoadNotice) => void;
}
/**
 * The hooks that exist only in a normal session with a controller: scheduling local changes,
 * window listeners and the late-bound host. A locked session or a session without a controller
 * (21.7) never mounts this component, so none of them can run there (40.11).
 */
function NormalSessionEffects({ session, host, onNotice }: NormalSessionEffectsProps) {
  usePersistenceSync(session);
  usePersistenceWindowListeners(session);
  usePersistenceHostBinding(host, onNotice);
  return null;
}
interface AppSessionProps {
  initialState: AppState;
  /** `null` when the session has no controller (storage inaccessible, 21.7). */
  session: SessionPersistence | null;
  statusStore: PersistenceStatusStore | null;
  initialNotices: readonly ShellNotice[];
  host: LateBoundPersistenceHost;
  /** True only when the session starts from the Recovery_Screen (focus would otherwise be lost). */
  shouldFocusHeadingOnMount?: boolean;
}
function AppSession({
  initialState,
  session,
  statusStore,
  initialNotices,
  host,
  shouldFocusHeadingOnMount = false,
}: AppSessionProps) {
  const announce = useAnnouncer();
  const [notices, setNotices] = useState(initialNotices);
  const [isUpdatedNoticeShown, setIsUpdatedNoticeShown] = useState(false);
  const handleDismissNotice = useCallback((notice: ShellNotice) => {
    setNotices((current) => current.filter((existing) => existing !== notice));
  }, []);
  const handleExternalNotice = useCallback(
    (notice: ExternalLoadNotice) => {
      const announcement = announcementForExternalLoad(notice);
      if (announcement !== null) announce(announcement.message, announcement.politeness);
      if (notice === 'updatedInAnotherTab') {
        setIsUpdatedNoticeShown(true);
      } else {
        // The unreadable-data banner announces itself when it mounts.
        setNotices((current) => (current.includes(notice) ? current : [...current, notice]));
      }
    },
    [announce]
  );
  return (
    <AppStateProvider initialState={initialState} persistence={statusStore}>
      {session?.mode === 'normal' && (
        <NormalSessionEffects session={session} host={host} onNotice={handleExternalNotice} />
      )}
      <ShellWithExport
        notices={notices}
        onDismissNotice={handleDismissNotice}
        shouldFocusHeadingOnMount={shouldFocusHeadingOnMount}
      >
        {isUpdatedNoticeShown && (
          <div className="mb-4">
            <Banner
              tone="info"
              onDismiss={() => {
                setIsUpdatedNoticeShown(false);
              }}
              dismissLabel="Dismiss notice"
            >
              <p>{UPDATED_IN_ANOTHER_TAB_MESSAGE}</p>
            </Banner>
          </div>
        )}
        <RouteOutlet onError={logError} />
      </ShellWithExport>
    </AppStateProvider>
  );
}

interface ShellWithExportProps {
  notices: readonly ShellNotice[];
  onDismissNotice: (notice: ShellNotice) => void;
  shouldFocusHeadingOnMount: boolean;
  children: ReactNode;
}

/**
 * The shell with the real export behind the banners' "Export" buttons (20.5, 40.4; 22.1).
 * It sits inside the state provider because the export reads the in-memory data. A failure shows
 * an error banner above the page (22.7).
 */
function ShellWithExport({
  notices,
  onDismissNotice,
  shouldFocusHeadingOnMount,
  children,
}: ShellWithExportProps) {
  const announce = useAnnouncer();
  const { exportData } = useExportData();
  const [isExportFailed, setIsExportFailed] = useState(false);
  const handleExport = useCallback(() => {
    const outcome = exportData();
    setIsExportFailed(!outcome.ok);
    if (outcome.ok) {
      announce(exportSuccessMessage(outcome.fileName), 'polite');
    } else {
      announce(EXPORT_FAILED_MESSAGE, 'assertive');
    }
  }, [exportData, announce]);
  return (
    <AppShell
      onExport={handleExport}
      notices={notices}
      onDismissNotice={onDismissNotice}
      shouldFocusHeadingOnMount={shouldFocusHeadingOnMount}
    >
      {isExportFailed && (
        <div className="mb-4">
          <Banner tone="error">
            <p>{EXPORT_FAILED_MESSAGE}</p>
          </Banner>
        </div>
      )}
      {children}
    </AppShell>
  );
}
function AppContent({ boot, deps }: AppProps) {
  const [lockedState, setLockedState] = useState<AppState | null>(null);
  const normalSession = useMemo<SessionPersistence | null>(
    () =>
      boot.kind === 'ready' && boot.controller !== null
        ? { mode: 'normal', controller: boot.controller }
        : null,
    [boot]
  );
  if (lockedState !== null) {
    // No controller, no status store, no listeners: a Session_Lock never touches storage (21.11).
    return (
      <AppSession
        initialState={lockedState}
        session={{ mode: 'locked' }}
        statusStore={null}
        initialNotices={[]}
        host={deps.host}
        shouldFocusHeadingOnMount
      />
    );
  }
  if (boot.kind === 'recovery') {
    return (
      <RecoveryScreen
        onLoadDemoData={() => {
          setLockedState(startLockedSession({ clock: deps.clock, newId: deps.newId }));
        }}
      />
    );
  }
  return (
    <AppSession
      initialState={boot.state}
      session={normalSession}
      statusStore={boot.controller ?? statusStoreWithoutController(boot)}
      initialNotices={boot.notices}
      host={deps.host}
    />
  );
}
/** Without a controller the only reason is inaccessible storage (21.7), which `bootstrap` reports. */
function statusStoreWithoutController(
  boot: Extract<BootResult, { kind: 'ready' }>
): PersistenceStatusStore | null {
  return boot.persistenceStatus === 'unavailable' ? UNAVAILABLE_PERSISTENCE_STORE : null;
}
/**
 * The application root, shared by `main.tsx` and the tests: error boundary, live regions, then the
 * Recovery_Screen, a locked session or a normal session depending on the boot result.
 */
export function App({ boot, deps }: AppProps) {
  const exportEnvironment = useMemo<ExportEnvironment>(
    () => ({ now: deps.clock, download: deps.download ?? downloadTextFile }),
    [deps.clock, deps.download]
  );
  return (
    <RootErrorBoundary onError={logError}>
      <LiveAnnouncer>
        <ExportEnvironmentContext value={exportEnvironment}>
          <AppContent boot={boot} deps={deps} />
        </ExportEnvironmentContext>
      </LiveAnnouncer>
    </RootErrorBoundary>
  );
}
