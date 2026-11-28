import type { PersistedData } from '@/domain/models/data-set';
import type { WorkingScenario } from '@/domain/models/scenario';

/**
 * Where the current `data` slice came from (design §3.8, §7.10). Persistence ignores `'startup'`
 * and `'external'`, so a value loaded from another tab is never written back by this tab.
 */
export type DataOrigin = 'startup' | 'local' | 'external';

/**
 * Session mode, set once at startup (design §3.8, §7.11; D-22, D-26). `'sessionLocked'` means
 * nothing is written to storage until PlugWise is reloaded (21.11). The reducer ignores it.
 */
export type PersistenceMode = 'normal' | 'sessionLocked';

/**
 * Root application state (design §3.8).
 *
 * Only `data` is persisted and exported. `working` is ephemeral (A-19, 22.5).
 */
export interface AppState {
  readonly data: PersistedData;
  readonly dataOrigin: DataOrigin;
  /** Bumps on import, reset and external load so forms re-initialize (24.2, 26.2). */
  readonly dataGeneration: number;
  readonly working: WorkingScenario;
  readonly persistence: PersistenceMode;
}
