import { useLayoutEffect } from 'react';
import type { ExternalLoadNotice } from '@/services/persistence-controller';
import { PersistedDataContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';
import type { LateBoundPersistenceHost } from '../persistence-host';
import { useUnsavedChanges } from '../unsaved-changes';
import { useAppDispatch } from './use-app-dispatch';
import { useLatest } from './use-latest';
/**
 * Connects a late-bound `PersistenceHost` to the mounted application (design §7.10.1, OD-21).
 *
 * - `getData` returns the data of the latest committed render, never a snapshot from mount.
 * - `hasUnsavedChanges` reads the existing Unsaved_Change registry (design §6.5); there is no
 *   second registry.
 * - `applyExternalData` is one `dataReplaced` dispatch with origin `'external'`, which resets the
 *   Working_Scenario and bumps `dataGeneration`; it is never scheduled for writing. A non-null
 *   notice is then passed to `onNotice`.
 *
 * @param binding - created before startup with `createLateBoundPersistenceHost`
 * @param onNotice - receives the message to show after an external load
 */
export function usePersistenceHostBinding(
  binding: LateBoundPersistenceHost,
  onNotice?: (notice: ExternalLoadNotice) => void
): void {
  const source = useRequiredContext(PersistedDataContext, 'usePersistenceHostBinding');
  const registry = useUnsavedChanges();
  const dispatch = useAppDispatch();
  const latestData = useLatest(source.data);
  const latestOnNotice = useLatest(onNotice);
  useLayoutEffect(
    () =>
      binding.bind({
        hasUnsavedChanges: () => registry.hasUnsavedChanges(),
        getData: () => latestData.current,
        applyExternalData(data, notice) {
          dispatch({ type: 'dataReplaced', data, origin: 'external' });
          if (notice !== null) latestOnNotice.current?.(notice);
        },
      }),
    [binding, registry, dispatch, latestData, latestOnNotice]
  );
}
