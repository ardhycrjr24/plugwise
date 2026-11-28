import { useLayoutEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import {
  UnsavedChangesRegistryContext,
  WORKING_SCENARIO_SOURCE,
  createUnsavedChangesRegistry,
  isWorkingScenarioDirty,
} from '../unsaved-changes';
import { appReducer } from '../state/app-reducer';
import type { AppState } from '../state/app-state';
import {
  ApplianceContext,
  DemoFlagContext,
  DispatchContext,
  PersistedDataContext,
  PersistenceStateContext,
  ScenarioContext,
  SessionLockedContext,
  SettingsContext,
  SimulatorContext,
} from './app-contexts';
import type { PersistenceStatusStore } from './persistence-status';

interface AppStateProviderProps {
  /** The state the session starts with (see `createInitialState`). */
  initialState: AppState;
  /** Status store of the persistence controller; `null` or absent when there is none. */
  persistence?: PersistenceStatusStore | null;
  children: ReactNode;
}

/**
 * Owns the application state (`useReducer(appReducer, initialState)`) and publishes each slice in
 * its own context (design §6.2). Slice values are taken straight from the state, so a slice keeps
 * its identity until a reducer step replaces it and unrelated consumers do not re-render.
 * Also owns the unsaved-changes registry (design §6.5) and reports the Working_Scenario to it.
 */
export function AppStateProvider({
  initialState,
  persistence = null,
  children,
}: AppStateProviderProps) {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const [registry] = useState(createUnsavedChangesRegistry);
  const persistedData = useMemo(
    () => ({ data: state.data, dataOrigin: state.dataOrigin }),
    [state.data, state.dataOrigin]
  );
  const isWorkingDirty = isWorkingScenarioDirty(state.working);

  useLayoutEffect(() => {
    registry.setDirty(WORKING_SCENARIO_SOURCE, isWorkingDirty);
    return () => {
      registry.setDirty(WORKING_SCENARIO_SOURCE, false);
    };
  }, [registry, isWorkingDirty]);

  return (
    <UnsavedChangesRegistryContext value={registry}>
      <ApplianceContext value={state.data.appliances}>
        <SettingsContext value={state.data.settings}>
          <ScenarioContext value={state.data.scenarios}>
            <DemoFlagContext value={state.data.isDemoData}>
              <SimulatorContext value={state.working}>
                <DispatchContext value={dispatch}>
                  <SessionLockedContext value={state.persistence === 'sessionLocked'}>
                    <PersistedDataContext value={persistedData}>
                      <PersistenceStateContext value={persistence}>
                        {children}
                      </PersistenceStateContext>
                    </PersistedDataContext>
                  </SessionLockedContext>
                </DispatchContext>
              </SimulatorContext>
            </DemoFlagContext>
          </ScenarioContext>
        </SettingsContext>
      </ApplianceContext>
    </UnsavedChangesRegistryContext>
  );
}
