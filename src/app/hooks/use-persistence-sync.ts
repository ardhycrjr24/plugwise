import { useEffect, useRef } from 'react';
import type { PersistedData } from '@/domain/models/data-set';
import { PersistedDataContext } from '../contexts/app-contexts';
import { getSessionController, type SessionPersistence } from '../contexts/session-persistence';
import { useRequiredContext } from '../contexts/use-required-context';
/**
 * Hands local data changes to the PersistenceController (design §2.3, §7.5; 20.1, 20.7).
 *
 * `schedule` is called only when the `data` object changed identity and its origin is `'local'`.
 * Startup and external data are never scheduled, so two tabs cannot echo writes (design §7.10). A
 * Working_Scenario change does not replace `data`, so it never schedules either, even though the
 * reducer marks the origin `'local'` for it. A locked session or a missing controller does nothing.
 *
 * The identity seen last lives in a ref that effects only advance, so StrictMode's repeated effect
 * run finds nothing new and cannot schedule twice.
 *
 * @param session - `SessionPersistence`, or `null` when the session has no controller (21.7)
 */
export function usePersistenceSync(session: SessionPersistence | null): void {
  const source = useRequiredContext(PersistedDataContext, 'usePersistenceSync');
  const controller = getSessionController(session);
  const lastSeen = useRef<PersistedData>(source.data);
  useEffect(() => {
    if (source.data === lastSeen.current) return;
    lastSeen.current = source.data;
    if (controller !== null && source.dataOrigin === 'local') controller.schedule(source.data);
  }, [controller, source]);
}
