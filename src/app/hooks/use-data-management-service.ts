import { useCallback, useMemo } from 'react';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import {
  prepareImport,
  type ImportIssue,
  type ImportOutcome,
  type ImportRejection,
  type ImportSource,
} from '@/services/import-file';
import { PersistedDataContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';
import { useAppDispatch } from './use-app-dispatch';
import { useLatest } from './use-latest';
import { useSubmitGuard } from './use-submit-guard';

/** Re-exported so components need not import `services`. */
export type { ImportIssue, ImportOutcome, ImportRejection, ImportSource };

/** Import and reset commands (requirements 23, 24.2, 26.2; design §7.8, §7.9). */
export interface DataManagementService {
  /** Checks a selected file and changes nothing (23.1, 23.9, 23.17). */
  prepareImport(file: ImportSource): Promise<ImportOutcome>;
  /**
   * Replaces Appliances, Settings, Scenarios and `isDemoData` in one `dataReplaced` action with
   * origin `'local'`, which also clears the Working_Scenario (24.2). Returns false when the call
   * repeats one whose result is not rendered yet.
   */
  applyImport(data: PersistedData): boolean;
  /** 26.2, 26.4: Demo_Data in one `dataReplaced` action. Returns false for a repeated call. */
  resetToDemoData(): boolean;
}

export function useDataManagementService(): DataManagementService {
  const source = useRequiredContext(PersistedDataContext, 'useDataManagementService');
  const dispatch = useAppDispatch();
  const guard = useSubmitGuard();
  const latest = useLatest(source.data);
  const replace = useCallback(
    (data: PersistedData): boolean => {
      const rendered = latest.current;
      if (guard.isRepeat(rendered)) return false;
      dispatch({ type: 'dataReplaced', data, origin: 'local' });
      guard.remember(rendered);
      return true;
    },
    [dispatch, guard, latest]
  );
  const applyImport = useCallback((data: PersistedData): boolean => replace(data), [replace]);
  const resetToDemoData = useCallback(
    // A new object, so the replacement is seen even when the state still holds `DEMO_DATA` itself.
    (): boolean => replace({ ...DEMO_DATA }),
    [replace]
  );
  return useMemo(
    () => ({ prepareImport, applyImport, resetToDemoData }),
    [applyImport, resetToDemoData]
  );
}
