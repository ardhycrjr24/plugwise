/**
 * `PersistenceHost` test double (design §7.10): records the external loads the controller applies
 * and lets a test set the unsaved-change flag and the tab's in-memory data.
 */
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { ExternalLoadNotice, PersistenceHost } from '@/services/persistence-controller';

export interface AppliedLoad {
  readonly data: PersistedData;
  readonly notice: ExternalLoadNotice | null;
}

export interface TestHost extends PersistenceHost {
  unsaved: boolean;
  data: PersistedData;
  readonly applied: AppliedLoad[];
}

export function createTestHost(
  initial: Partial<Pick<TestHost, 'unsaved' | 'data'>> = {}
): TestHost {
  const host: TestHost = {
    unsaved: initial.unsaved ?? false,
    data: initial.data ?? DEMO_DATA,
    applied: [],
    hasUnsavedChanges: () => host.unsaved,
    getData: () => host.data,
    applyExternalData(data, notice) {
      host.applied.push({ data, notice });
      host.data = data;
    },
  };
  return host;
}
