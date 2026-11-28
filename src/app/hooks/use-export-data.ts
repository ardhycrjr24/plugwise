import { useCallback, useContext, useMemo } from 'react';
import { canExport } from '@/domain/serialization/snapshot';
import { exportDataFile, type ExportOutcome } from '@/services/export-download';
import { ExportEnvironmentContext } from '../contexts/export-environment';
import { PersistedDataContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';
import { useLatest } from './use-latest';

/** Re-exported so components need not import `services`. */
export type { ExportOutcome };

/** The export command (requirements 22.1, 22.6, 22.7, 21.11(i); design §7.7). */
export interface DataExport {
  /** False while the in-memory data fails the snapshot check (D-26). */
  readonly canExport: boolean;
  /**
   * Downloads the current in-memory data. Changes no state and touches no storage, so it works in
   * a Session_Lock and during a cross-tab conflict. Never throws.
   */
  readonly exportData: () => ExportOutcome;
}

export function useExportData(): DataExport {
  const source = useRequiredContext(PersistedDataContext, 'useExportData');
  const environment = useContext(ExportEnvironmentContext);
  const latest = useLatest({ data: source.data, environment });
  const exportData = useCallback((): ExportOutcome => {
    const { data, environment: current } = latest.current;
    return exportDataFile(data, current.now(), current.download);
  }, [latest]);
  const isExportable = useMemo(() => canExport(source.data), [source.data]);
  return useMemo(() => ({ canExport: isExportable, exportData }), [isExportable, exportData]);
}
