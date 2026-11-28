import { useCallback, useMemo } from 'react';
import { collectTakenApplianceIds, createAppliance, createDuplicateName } from '@/domain/factories';
import type { Appliance, ApplianceDraft, ApplianceId } from '@/domain/models/appliance';
import { MAX_APPLIANCES } from '@/domain/models/limits';
import type { Scenario } from '@/domain/models/scenario';
import { validateApplianceDraft } from '@/domain/validation';
import { createId } from '@/lib/id';
import { APPLIANCE_LIMIT_MESSAGE } from './messages';
import { OK, type ActionResult, type ServiceDeps } from './service-types';
import { useAppDispatch } from './use-app-dispatch';
import { useAppliances } from './use-appliances';
import { useLatest } from './use-latest';
import { useScenarios } from './use-scenarios';
import { useSettings } from './use-settings';
import { useSubmitGuard } from './use-submit-guard';
import { useWorkingScenario } from './use-working-scenario';

/** Appliance commands (design §6.3). Every command validates before it dispatches. */
export interface ApplianceService {
  /** 1.4, 1.9 */
  addAppliance(draft: ApplianceDraft): ActionResult;
  /** 2.2, 2.5 */
  updateAppliance(id: ApplianceId, draft: ApplianceDraft): ActionResult;
  /** 4.1 to 4.6 */
  duplicateAppliance(id: ApplianceId): ActionResult;
  /** 3.2, 3.3: the cascade is one reducer step. */
  deleteAppliance(id: ApplianceId): void;
  /** 3.1: how many saved Scenarios hold an Override for this Appliance. */
  countScenariosReferencing(id: ApplianceId): number;
}

const LIMIT_RESULT: ActionResult = { ok: false, reason: 'limit', message: APPLIANCE_LIMIT_MESSAGE };
const NOT_FOUND: ActionResult = { ok: false, reason: 'notFound' };

function countReferences(scenarios: readonly Scenario[], id: ApplianceId): number {
  return scenarios.filter((scenario) =>
    Object.prototype.hasOwnProperty.call(scenario.applianceOverrides, id)
  ).length;
}

/**
 * @param deps - injected `newId` (default `createId`); only ids are needed here
 */
export function useApplianceService(deps?: ServiceDeps): ApplianceService {
  const appliances = useAppliances();
  const settings = useSettings();
  const scenarios = useScenarios();
  const working = useWorkingScenario();
  const dispatch = useAppDispatch();
  const guard = useSubmitGuard();
  const latest = useLatest({
    appliances,
    settings,
    scenarios,
    working,
    newId: deps?.newId ?? createId,
  });

  const addAppliance = useCallback(
    (draft: ApplianceDraft): ActionResult => {
      const current = latest.current;
      if (guard.isRepeat(current.appliances)) return OK;
      if (current.appliances.length >= MAX_APPLIANCES) return LIMIT_RESULT;
      const checked = validateApplianceDraft(draft, {
        billingPeriodDays: current.settings.billingPeriodDays,
      });
      if (!checked.isValid) return { ok: false, reason: 'validation', errors: checked.errors };
      const appliance = createAppliance(
        checked.value,
        collectTakenApplianceIds(current.appliances, current.scenarios, current.working.overrides),
        current.newId
      );
      guard.remember(current.appliances);
      dispatch({ type: 'applianceAdded', appliance });
      return OK;
    },
    [dispatch, guard, latest]
  );

  const updateAppliance = useCallback(
    (id: ApplianceId, draft: ApplianceDraft): ActionResult => {
      const current = latest.current;
      if (!current.appliances.some((appliance) => appliance.id === id)) return NOT_FOUND;
      const checked = validateApplianceDraft(draft, {
        billingPeriodDays: current.settings.billingPeriodDays,
      });
      if (!checked.isValid) return { ok: false, reason: 'validation', errors: checked.errors };
      const appliance: Appliance = { ...checked.value, id };
      dispatch({ type: 'applianceUpdated', appliance });
      return OK;
    },
    [dispatch, latest]
  );

  const duplicateAppliance = useCallback(
    (id: ApplianceId): ActionResult => {
      const current = latest.current;
      const source = current.appliances.find((appliance) => appliance.id === id);
      if (source === undefined) return NOT_FOUND;
      if (guard.isRepeat(current.appliances)) return OK;
      if (current.appliances.length >= MAX_APPLIANCES) return LIMIT_RESULT;
      const { id: _sourceId, ...fields } = source;
      const copy = createAppliance(
        { ...fields, name: createDuplicateName(source.name) },
        collectTakenApplianceIds(current.appliances, current.scenarios, current.working.overrides),
        current.newId
      );
      guard.remember(current.appliances);
      dispatch({ type: 'applianceDuplicated', sourceId: id, copy });
      return OK;
    },
    [dispatch, guard, latest]
  );

  const deleteAppliance = useCallback(
    (id: ApplianceId): void => {
      dispatch({ type: 'applianceDeleted', id });
    },
    [dispatch]
  );

  // Read during render by delete dialogs, so it follows the rendered slice, not the latest ref.
  const countScenariosReferencing = useCallback(
    (id: ApplianceId): number => countReferences(scenarios, id),
    [scenarios]
  );

  return useMemo(
    () => ({
      addAppliance,
      updateAppliance,
      duplicateAppliance,
      deleteAppliance,
      countScenariosReferencing,
    }),
    [addAppliance, updateAppliance, duplicateAppliance, deleteAppliance, countScenariosReferencing]
  );
}
