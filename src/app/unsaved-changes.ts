import { createContext, useId, useLayoutEffect } from 'react';
import type { WorkingScenario } from '@/domain/models/scenario';
import { useRequiredContext } from './contexts/use-required-context';

/** Read side of the registry: what the cross-tab logic asks (design §7.10). */
export interface UnsavedChangesReader {
  /** True while any registered source is dirty. Reads current values, never triggers a render. */
  hasUnsavedChanges(): boolean;
}

export interface UnsavedChangesRegistry extends UnsavedChangesReader {
  /** Marks a source dirty or clean. A clean source is removed, so nothing leaks. */
  setDirty(sourceId: string, isDirty: boolean): void;
}

/** Source id used by `AppStateProvider` for the Working_Scenario (design §6.5, source 3). */
export const WORKING_SCENARIO_SOURCE = 'working-scenario';

/**
 * Creates an empty registry (design §6.5). It is a plain set of dirty source ids, held in a ref
 * by the provider, so registering and unregistering never re-renders anything.
 */
export function createUnsavedChangesRegistry(): UnsavedChangesRegistry {
  const dirtySources = new Set<string>();
  return {
    setDirty(sourceId, isDirty) {
      if (isDirty) {
        dirtySources.add(sourceId);
      } else {
        dirtySources.delete(sourceId);
      }
    },
    hasUnsavedChanges() {
      return dirtySources.size > 0;
    },
  };
}

/**
 * Source 3 of design §6.5: any Override or any entry in `invalidInputs`. Opening a saved
 * Scenario with no Overrides, or having reset the simulation, is not an Unsaved_Change.
 */
export function isWorkingScenarioDirty(working: WorkingScenario): boolean {
  return (
    Object.keys(working.overrides).length > 0 ||
    Object.values(working.invalidInputs).some((fields) => Object.keys(fields).length > 0)
  );
}

/** Provided by `AppStateProvider` only. */
export const UnsavedChangesRegistryContext = createContext<UnsavedChangesRegistry | null>(null);

/**
 * Reports whether the calling UI is an Unsaved_Change source (design §6.5): an open Appliance
 * form, Settings form or Scenario name/description dialog whose values differ from the stored or
 * prefilled ones, or an import waiting for confirmation. The source is removed when `isDirty`
 * becomes false and when the component unmounts. It is never used to prompt on navigation (27.5).
 *
 * @param isDirty - true while this UI holds values that are not saved
 */
export function useRegisterUnsavedChanges(isDirty: boolean): void {
  const registry = useRequiredContext(UnsavedChangesRegistryContext, 'useRegisterUnsavedChanges');
  const sourceId = useId();
  useLayoutEffect(() => {
    registry.setDirty(sourceId, isDirty);
    return () => {
      registry.setDirty(sourceId, false);
    };
  }, [registry, sourceId, isDirty]);
}

/**
 * Gives the cross-tab logic the registry's read side. The returned object is stable for the life
 * of the provider; call `hasUnsavedChanges()` at the moment of the decision.
 */
export function useUnsavedChanges(): UnsavedChangesReader {
  return useRequiredContext(UnsavedChangesRegistryContext, 'useUnsavedChanges');
}
