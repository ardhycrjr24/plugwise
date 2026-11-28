/**
 * Session_Lock startup (design §7.11; requirements 21.10, 21.11, 26.4, 40.11; D-22, D-26).
 *
 * Called by the Recovery_Screen's "Load Demo Data" handler. It takes no `StorageLike`, so it
 * cannot read or write storage, and it creates no persistence controller.
 */
import type { AppState } from '@/app/state/app-state';
import { DEMO_DATA } from '@/domain/models/demo-data';

import type { BootDeps } from './bootstrap';
import { createStartupState } from './bootstrap';

/**
 * Returns the in-memory Demo_Data state for a locked session: `isDemoData` and
 * `settings.isExampleTariff` are true (26.4), `dataOrigin` is `'startup'`, `dataGeneration` is 0,
 * `working` is the shared `EMPTY_WORKING`, and `persistence` is `'sessionLocked'`.
 *
 * @param _deps - `clock` and `newId` as required by the design signature. Demo_Data has fixed ids
 *   and carries no timestamp, so neither is called; nothing is written that would need them.
 */
export function startLockedSession(_deps: Pick<BootDeps, 'clock' | 'newId'>): AppState {
  return createStartupState(DEMO_DATA, 'sessionLocked');
}
