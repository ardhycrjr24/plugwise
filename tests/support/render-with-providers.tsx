/**
 * Renders a component with the providers it actually needs (Task 21.4). There is no router: shared
 * components and error boundaries do not depend on the hash route.
 *
 * Tree: `LiveAnnouncer` > `AppStateProvider` > `div#app-root` > component. `#app-root` is the
 * element `Modal` makes inert; the live regions sit outside it so announcements stay reachable
 * while a dialog is open. Storage, clock and id source are injected and returned so a test can hand
 * them to services (`ServiceDeps`) and inspect storage calls. No production provider is added.
 */
import type { ReactElement, ReactNode } from 'react';
import { render, type RenderResult } from '@testing-library/react';
import { AppStateProvider } from '@/app/contexts';
import type { PersistenceStatusStore } from '@/app/contexts';
import type { ServiceDeps } from '@/app/hooks';
import { createInitialState } from '@/app/state/initial-state';
import { LiveAnnouncer } from '@/components/shared/live-announcer';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { fixedClock, sequentialIds } from './app-harness';
import { createSpyStorage, type SpyStorage } from './memory-storage';

export interface RenderWithProvidersOptions {
  /** Data the session starts with; defaults to the demo data. */
  readonly data?: PersistedData;
  /** `'sessionLocked'` starts a locked session (21.10). */
  readonly persistence?: 'normal' | 'sessionLocked';
  readonly persistenceStore?: PersistenceStatusStore | null;
  /** Storage double handed back to the test; defaults to a recording in-memory storage. */
  readonly storage?: SpyStorage;
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** Wrap in `LiveAnnouncer` (default true). */
  readonly withAnnouncer?: boolean;
  /** Wrap the component in `div#app-root` (default true). */
  readonly withAppRoot?: boolean;
}

export interface ProvidersRenderResult extends RenderResult {
  readonly storage: SpyStorage;
  /** `{ newId, now }` ready to pass to a service hook. */
  readonly deps: Required<ServiceDeps>;
}

export function renderWithProviders(
  ui: ReactElement,
  options: RenderWithProvidersOptions = {}
): ProvidersRenderResult {
  const storage = options.storage ?? createSpyStorage();
  const deps = { newId: options.newId ?? sequentialIds(), now: options.now ?? fixedClock };
  const initialState = createInitialState(options.data ?? DEMO_DATA, options.persistence);
  const withAppRoot = options.withAppRoot ?? true;
  const withAnnouncer = options.withAnnouncer ?? true;

  const wrap = (children: ReactNode): ReactElement => {
    const inner = (
      <AppStateProvider initialState={initialState} persistence={options.persistenceStore ?? null}>
        {withAppRoot ? <div id="app-root">{children}</div> : children}
      </AppStateProvider>
    );
    return withAnnouncer ? <LiveAnnouncer>{inner}</LiveAnnouncer> : inner;
  };

  const result = render(wrap(ui));
  return {
    ...result,
    rerender: (next: ReactNode) => {
      result.rerender(wrap(next));
    },
    storage,
    deps,
  };
}
