import { useCallback, useMemo } from 'react';
import { createScenario as buildScenario } from '@/domain/factories';
import type { ApplianceId } from '@/domain/models/appliance';
import { MAX_SCENARIOS } from '@/domain/models/limits';
import type { OverridableNumericField } from '@/domain/models/scenario';
import { validateOverrideInput, validateScenarioMetaDraft } from '@/domain/validation';
import type { ScenarioMetaDraft } from '@/domain/validation';
import { systemClock } from '@/lib/clock';
import { createId } from '@/lib/id';
import type { SimulatorView } from '../state/simulator-view';
import {
  COMPARISON_UNAVAILABLE_MESSAGE,
  FIX_INPUTS_BEFORE_SAVING_MESSAGE,
  SCENARIO_LIMIT_MESSAGE,
} from './messages';
import { OK, type ActionResult, type ServiceDeps } from './service-types';
import { useAppDispatch } from './use-app-dispatch';
import { useAppliances } from './use-appliances';
import { useLatest } from './use-latest';
import { useScenarios } from './use-scenarios';
import { useSettings } from './use-settings';
import { useSimulatorView } from './use-simulator-view';
import { useSubmitGuard } from './use-submit-guard';
import { useWorkingScenario } from './use-working-scenario';

/** Simulator commands (design §5.6, §6.3). None of them changes the Baseline (15.5). */
export interface SimulatorService {
  /** 15.3, 15.6: invalid text only fills `invalidInputs`; valid text sets or removes one Override field. */
  setOverrideInput(applianceId: ApplianceId, field: OverridableNumericField, raw: string): void;
  /** 15.10 */
  setIncluded(applianceId: ApplianceId, isIncluded: boolean): void;
  /** 15.7 */
  resetSimulation(): void;
  /** 15.8, 15.12, 15.13, 17.13: creates a Scenario from the Working_Scenario and links it. */
  saveAsNewScenario(meta: ScenarioMetaDraft): ActionResult;
  /** 15.16, 17.3, 17.10: call after the confirmation dialog. Replaces only the linked Scenario's Overrides. */
  updateLinkedScenario(): ActionResult;
}

const LIMIT_RESULT: ActionResult = { ok: false, reason: 'limit', message: SCENARIO_LIMIT_MESSAGE };

/** Why saving is refused for a view that is not `ready`; shown next to the save controls. */
function cannotSave(view: SimulatorView): ActionResult {
  return {
    ok: false,
    reason: 'validation',
    errors: {
      simulator:
        view.kind === 'unavailable'
          ? COMPARISON_UNAVAILABLE_MESSAGE
          : FIX_INPUTS_BEFORE_SAVING_MESSAGE,
    },
  };
}

/**
 * @param deps - injected `newId` and `now` (defaults `createId`, `systemClock`)
 */
export function useSimulatorService(deps?: ServiceDeps): SimulatorService {
  const appliances = useAppliances();
  const settings = useSettings();
  const scenarios = useScenarios();
  const working = useWorkingScenario();
  const view = useSimulatorView();
  const dispatch = useAppDispatch();
  const guard = useSubmitGuard();
  const latest = useLatest({
    appliances,
    settings,
    scenarios,
    working,
    view,
    newId: deps?.newId ?? createId,
    now: deps?.now ?? systemClock,
  });

  const setOverrideInput = useCallback(
    (applianceId: ApplianceId, field: OverridableNumericField, raw: string): void => {
      const current = latest.current;
      const appliance = current.appliances.find((candidate) => candidate.id === applianceId);
      if (appliance === undefined) return;
      const checked = validateOverrideInput(field, raw, {
        billingPeriodDays: current.settings.billingPeriodDays,
      });
      if (checked.isValid) {
        dispatch({
          type: 'workingOverrideSet',
          applianceId,
          field,
          value: checked.value,
          baselineValue: appliance[field],
        });
      } else {
        dispatch({
          type: 'workingInputInvalid',
          applianceId,
          field,
          raw,
          message: checked.errors[field] ?? '',
        });
      }
    },
    [dispatch, latest]
  );

  const setIncluded = useCallback(
    (applianceId: ApplianceId, isIncluded: boolean): void => {
      dispatch({ type: 'workingExclusionSet', applianceId, isExcluded: !isIncluded });
    },
    [dispatch]
  );

  const resetSimulation = useCallback((): void => {
    dispatch({ type: 'workingReset' });
  }, [dispatch]);

  const saveAsNewScenario = useCallback(
    (meta: ScenarioMetaDraft): ActionResult => {
      const current = latest.current;
      if (guard.isRepeat(current.scenarios)) return OK;
      if (current.scenarios.length >= MAX_SCENARIOS) return LIMIT_RESULT;
      if (!current.view.canSave) return cannotSave(current.view);
      const checked = validateScenarioMetaDraft(meta);
      if (!checked.isValid) return { ok: false, reason: 'validation', errors: checked.errors };
      const created = buildScenario(
        checked.value,
        new Set(current.scenarios.map((existing) => existing.id)),
        current.newId,
        current.now
      );
      // A copy, so later Simulator edits never reach the saved Scenario (15.8).
      const scenario = {
        ...created,
        applianceOverrides: structuredClone(current.working.overrides),
      };
      guard.remember(current.scenarios);
      dispatch({ type: 'scenarioCreated', scenario });
      dispatch({ type: 'workingLinked', sourceScenarioId: scenario.id });
      return OK;
    },
    [dispatch, guard, latest]
  );

  const updateLinkedScenario = useCallback((): ActionResult => {
    const current = latest.current;
    const { sourceScenarioId } = current.working;
    const linked =
      sourceScenarioId === null
        ? undefined
        : current.scenarios.find((scenario) => scenario.id === sourceScenarioId);
    if (linked === undefined) return { ok: false, reason: 'notFound' };
    if (!current.view.canSave) return cannotSave(current.view);
    dispatch({
      type: 'scenarioOverridesSaved',
      id: linked.id,
      overrides: current.working.overrides,
    });
    return OK;
  }, [dispatch, latest]);

  return useMemo(
    () => ({
      setOverrideInput,
      setIncluded,
      resetSimulation,
      saveAsNewScenario,
      updateLinkedScenario,
    }),
    [setOverrideInput, setIncluded, resetSimulation, saveAsNewScenario, updateLinkedScenario]
  );
}
