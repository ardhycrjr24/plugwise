import { useMemo } from 'react';
import { canExport } from '@/domain/serialization/snapshot';
import { PersistedDataContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/** True while the in-memory data passes the snapshot check, so an export is meaningful (D-26). */
export function useCanExport(): boolean {
  const { data } = useRequiredContext(PersistedDataContext, 'useCanExport');
  return useMemo(() => canExport(data), [data]);
}
