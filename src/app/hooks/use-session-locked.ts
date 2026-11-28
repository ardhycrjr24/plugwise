import { SessionLockedContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/**
 * True in a Session_Lock (`AppState.persistence === 'sessionLocked'`, 21.10, D-26). Derived only
 * from application state; it never reads storage.
 */
export function useSessionLocked(): boolean {
  return useRequiredContext(SessionLockedContext, 'useSessionLocked');
}
