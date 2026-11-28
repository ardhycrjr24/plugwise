import type { PersistedData } from '@/domain/models/data-set';
import { EMPTY_WORKING } from '@/lib/empty-working';

import type { AppState, PersistenceMode } from './app-state';

export { EMPTY_WORKING };

/**
 * Builds the state a session starts with (design §3.8, §7.1, §7.11).
 *
 * `dataOrigin` is `'startup'` so persistence does not write back data that was just loaded, and
 * `dataGeneration` starts at 0. A Session_Lock passes `'sessionLocked'` (21.10, D-26).
 *
 * @param data - the loaded or Demo_Data set
 * @param persistence - session mode; `'normal'` unless the Recovery_Screen locked the session
 */
export function createInitialState(
  data: PersistedData,
  persistence: PersistenceMode = 'normal'
): AppState {
  return {
    data,
    dataOrigin: 'startup',
    dataGeneration: 0,
    working: EMPTY_WORKING,
    persistence,
  };
}
