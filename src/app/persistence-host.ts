import type { PersistedData } from '@/domain/models/data-set';
import type { ExternalLoadNotice, PersistenceHost } from '@/services/persistence-controller';
/**
 * A `PersistenceHost` that can be handed to `bootstrap` before React renders and connected to the
 * mounted application afterwards (design §7.10.1, OD-21: injected and late-bound).
 *
 * `bind` installs the real implementation and returns a function that removes it again, so
 * StrictMode's mount, cleanup, mount leaves exactly one implementation. While nothing is bound the
 * host is conservative: it reports an Unsaved_Change (so a foreign value becomes a conflict and is
 * never loaded without the application) and refuses to read or replace data.
 */
export interface LateBoundPersistenceHost {
  readonly host: PersistenceHost;
  bind(implementation: PersistenceHost): () => void;
}
export function createLateBoundPersistenceHost(): LateBoundPersistenceHost {
  let bound: PersistenceHost | null = null;
  const requireBound = (member: string): PersistenceHost => {
    if (bound === null) {
      throw new Error(`PersistenceHost.${member} was called before the application was mounted.`);
    }
    return bound;
  };
  return {
    host: {
      hasUnsavedChanges: () => bound?.hasUnsavedChanges() ?? true,
      getData: (): PersistedData => requireBound('getData').getData(),
      applyExternalData: (data: PersistedData, notice: ExternalLoadNotice | null): void => {
        requireBound('applyExternalData').applyExternalData(data, notice);
      },
    },
    bind(implementation) {
      bound = implementation;
      return () => {
        // Only the most recent binding is removed, so a late cleanup cannot unbind a newer one.
        if (bound === implementation) bound = null;
      };
    },
  };
}
