/**
 * Test harness for the application layer (Task 16.3): renders a hook inside `AppStateProvider`
 * with a chosen data set, deterministic ids and a fixed clock.
 */
import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { AppStateProvider } from '@/app/contexts';
import type { PersistenceStatusStore } from '@/app/contexts';
import { createInitialState } from '@/app/state/initial-state';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { WorkingScenario } from '@/domain/models/scenario';

export const FIXED_NOW = '2025-03-04T05:06:07.000Z';
export const fixedClock = (): Date => new Date(FIXED_NOW);

/** Ids `prefix-1`, `prefix-2`, ... so assertions can name the generated id. */
export function sequentialIds(prefix = 'id'): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

interface HarnessOptions {
  readonly data?: PersistedData;
  readonly working?: Partial<WorkingScenario>;
  readonly persistence?: PersistenceStatusStore | null;
}

export function renderInApp<T>(useProbe: () => T, options: HarnessOptions = {}) {
  const base = createInitialState(options.data ?? DEMO_DATA);
  const initialState = { ...base, working: { ...base.working, ...options.working } };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AppStateProvider initialState={initialState} persistence={options.persistence ?? null}>
      {children}
    </AppStateProvider>
  );
  return renderHook(useProbe, { wrapper });
}
