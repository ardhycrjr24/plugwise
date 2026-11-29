import type { ReactNode } from 'react';
import { useClearWorkingOnLeaveSimulator, type ShellNotice } from '@/app/hooks';
import { MAIN_CONTENT_ID, useFocusHeadingOnMount, useHashRoute, useRouteFocus } from '@/app/router';
import { AppHeader } from './app-header';
import { CompactNav } from './compact-nav';
import { GlobalBanners } from './global-banners';
import { PageContainer } from './page-container';
import { PrimaryNav } from './primary-nav';
import { SkipLink } from './skip-link';

export interface AppShellProps {
  /** The route outlet (Task 22.3). */
  children: ReactNode;
  /** The "Export" action of the global banners. */
  onExport: () => void;
  /** Boot notices to show in the banner region (Task 22.3 supplies them). */
  notices?: readonly ShellNotice[];
  /** Called when the user dismisses a notice; see `GlobalBannersProps`. */
  onDismissNotice?: (notice: ShellNotice) => void;
  /** Focus the page heading once on mount (after the Recovery_Screen handover, A-3). */
  shouldFocusHeadingOnMount?: boolean;
}

/**
 * Page frame (design §8.1, §11.2). `#app-root` holds everything a modal makes inert; `#modal-root`
 * is its sibling, so an open dialog is not inert itself. Pages render their own `h1` inside
 * `main#main-content`; after in-app navigation focus moves to it (A-37), not to `main`.
 */
export function AppShell({
  children,
  onExport,
  notices,
  onDismissNotice,
  shouldFocusHeadingOnMount = false,
}: AppShellProps) {
  const match = useHashRoute();
  useRouteFocus(match);
  useFocusHeadingOnMount(shouldFocusHeadingOnMount);
  useClearWorkingOnLeaveSimulator(match);

  return (
    <>
      <div id="app-root" className="flex min-h-screen flex-col">
        <SkipLink />
        <AppHeader>
          <PrimaryNav match={match} />
        </AppHeader>
        <GlobalBanners onExport={onExport} notices={notices} onDismissNotice={onDismissNotice} />
        <main
          id={MAIN_CONTENT_ID}
          tabIndex={-1}
          className="min-w-0 flex-1 pt-8 md:pt-10 pb-[calc(var(--compact-nav-height)+1.5rem)] md:pb-6"
        >
          {/* The container adds 8 px (16 px at md) so the page ends 32 px (40 px at md) above the bottom. */}
          <PageContainer className="pb-2 md:pb-4">{children}</PageContainer>
        </main>
        <CompactNav match={match} />
      </div>
      <div id="modal-root" />
    </>
  );
}
