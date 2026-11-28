/**
 * `useSessionLocked` (Task 17.6; design §6.2, §7.11; requirements 21.10, D-26). Runs in the dom
 * project because the hook needs React. The node-project boundary tests live in
 * `tests/unit/services/locked-session.test.ts`.
 */
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppStateProvider } from '@/app/contexts';
import { useSessionLocked } from '@/app/hooks';
import { useAppDispatch } from '@/app/hooks/use-app-dispatch';
import { createInitialState } from '@/app/state/initial-state';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { startLockedSession } from '@/services/locked-session';
import { createSpyStorage } from '../support/memory-storage';
import { fixedClock, renderInApp } from '../support/app-harness';

const lockedDeps = { clock: fixedClock, newId: () => 'unused-id' };

/** Spies every storage method the hook could reach through the ambient `localStorage`. */
function spyOnAmbientStorage() {
  const storage = createSpyStorage();
  vi.stubGlobal('localStorage', storage);
  return storage;
}

function useLockedProbe() {
  return { isLocked: useSessionLocked(), dispatch: useAppDispatch() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useSessionLocked', () => {
  it('is true for the state returned by startLockedSession', () => {
    const storage = spyOnAmbientStorage();
    const lockedState = startLockedSession(lockedDeps);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AppStateProvider initialState={lockedState}>{children}</AppStateProvider>
    );

    const { result } = renderHook(() => useSessionLocked(), { wrapper });

    expect(result.current).toBe(true);
    expect(storage.calls).toEqual([]);
  });

  it('is false for a normal session', () => {
    const storage = spyOnAmbientStorage();

    const { result } = renderInApp(() => useSessionLocked());

    expect(createInitialState(DEMO_DATA).persistence).toBe('normal');
    expect(result.current).toBe(false);
    expect(storage.calls).toEqual([]);
  });

  it('stays true after dataReplaced and never touches storage', () => {
    const storage = spyOnAmbientStorage();
    const lockedState = startLockedSession(lockedDeps);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AppStateProvider initialState={lockedState}>{children}</AppStateProvider>
    );

    const { result } = renderHook(useLockedProbe, { wrapper });
    act(() => {
      result.current.dispatch({ type: 'dataReplaced', data: DEMO_DATA, origin: 'local' });
    });
    act(() => {
      result.current.dispatch({
        type: 'dataReplaced',
        data: { ...DEMO_DATA, appliances: [] },
        origin: 'local',
      });
    });

    expect(result.current.isLocked).toBe(true);
    expect(storage.calls).toEqual([]);
  });
});
