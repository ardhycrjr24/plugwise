import type { PersistenceState } from '@/services/persistence-controller';
import { usePersistenceState } from './use-persistence-state';
const STORAGE_STATUSES: readonly unknown[] = ['ok', 'failing', 'unavailable'];
function isPersistenceState(value: unknown): value is PersistenceState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    STORAGE_STATUSES.includes(value.status) &&
    'conflict' in value
  );
}
/**
 * The controller's `status` and `conflict` (design §6.2, §7.1), re-read through
 * `useSyncExternalStore` whenever the controller notifies. `null` when the provider has no status
 * store (a Session_Lock, or storage that cannot be accessed): there is then no warning state to
 * show from the controller and no conflict can exist (40.11).
 */
export function usePersistenceStatus(): PersistenceState | null {
  const state = usePersistenceState();
  return isPersistenceState(state) ? state : null;
}
