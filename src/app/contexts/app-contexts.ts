import { createContext, type Dispatch } from 'react';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import type { Scenario, WorkingScenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import type { AppAction } from '../state/app-actions';
import type { DataOrigin } from '../state/app-state';
import type { PersistenceStatusStore } from './persistence-status';

/**
 * Raw slice contexts of design §6.2. They are internal to `src/app`: components read them only
 * through the hooks in `src/app/hooks`, so the provider layout can change without touching pages.
 * A `null` default means "no `AppStateProvider` above".
 */
export const ApplianceContext = createContext<readonly Appliance[] | null>(null);
export const SettingsContext = createContext<ElectricitySettings | null>(null);
export const ScenarioContext = createContext<readonly Scenario[] | null>(null);
export const DemoFlagContext = createContext<boolean | null>(null);
/** `AppState.persistence === 'sessionLocked'` (design §6.1, D-26). */
export const SessionLockedContext = createContext<boolean | null>(null);
export const SimulatorContext = createContext<WorkingScenario | null>(null);
export const DispatchContext = createContext<Dispatch<AppAction> | null>(null);

/**
 * `undefined`: no provider. `null`: provider without a status store (no controller, for example in
 * a Session_Lock, design §7.11). Otherwise the store to subscribe to.
 */
export const PersistenceStateContext = createContext<PersistenceStatusStore | null | undefined>(
  undefined
);

/**
 * What persistence needs from `AppState`: the whole `data` object (its identity is what
 * `usePersistenceSync` compares) and where it came from (design §7.5, §7.10). Slice contexts
 * cannot supply this, because they expose parts of `data` and not its origin.
 */
export interface PersistedDataSource {
  readonly data: PersistedData;
  readonly dataOrigin: DataOrigin;
}
export const PersistedDataContext = createContext<PersistedDataSource | null>(null);
