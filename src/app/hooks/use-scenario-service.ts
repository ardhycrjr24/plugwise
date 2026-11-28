import { useCallback, useMemo } from 'react';
import { createScenario as buildScenario } from '@/domain/factories';
import { MAX_SCENARIOS } from '@/domain/models/limits';
import { validateScenarioMetaDraft, type ScenarioMetaDraft } from '@/domain/validation';
import { createId } from '@/lib/id';
import { systemClock } from '@/lib/clock';
import { SCENARIO_LIMIT_MESSAGE } from './messages';
import { OK, type ActionResult, type ServiceDeps } from './service-types';
import { useAppDispatch } from './use-app-dispatch';
import { useLatest } from './use-latest';
import { useScenarios } from './use-scenarios';
import { useSubmitGuard } from './use-submit-guard';

/** Scenario commands (design §6.3, §5.9). */
export interface ScenarioService {
  /** 17.1, 17.2, 17.13 */
  createScenario(meta: ScenarioMetaDraft): ActionResult;
  /** 17.4, 17.9: only `name` changes. */
  renameScenario(id: string, name: string): ActionResult;
  /** 17.6 */
  deleteScenario(id: string): void;
  /** 15.9, 15.17: copies the Scenario's Overrides into the Working_Scenario. Navigation is the caller's job. */
  openInSimulator(id: string): void;
}

const LIMIT_RESULT: ActionResult = { ok: false, reason: 'limit', message: SCENARIO_LIMIT_MESSAGE };

/**
 * @param deps - injected `newId` and `now` (defaults `createId`, `systemClock`)
 */
export function useScenarioService(deps?: ServiceDeps): ScenarioService {
  const scenarios = useScenarios();
  const dispatch = useAppDispatch();
  const guard = useSubmitGuard();
  const latest = useLatest({
    scenarios,
    newId: deps?.newId ?? createId,
    now: deps?.now ?? systemClock,
  });

  const createScenario = useCallback(
    (meta: ScenarioMetaDraft): ActionResult => {
      const current = latest.current;
      if (guard.isRepeat(current.scenarios)) return OK;
      if (current.scenarios.length >= MAX_SCENARIOS) return LIMIT_RESULT;
      const checked = validateScenarioMetaDraft(meta);
      if (!checked.isValid) return { ok: false, reason: 'validation', errors: checked.errors };
      const scenario = buildScenario(
        checked.value,
        new Set(current.scenarios.map((existing) => existing.id)),
        current.newId,
        current.now
      );
      guard.remember(current.scenarios);
      dispatch({ type: 'scenarioCreated', scenario });
      return OK;
    },
    [dispatch, guard, latest]
  );

  const renameScenario = useCallback(
    (id: string, name: string): ActionResult => {
      const existing = latest.current.scenarios.find((scenario) => scenario.id === id);
      if (existing === undefined) return { ok: false, reason: 'notFound' };
      // The stored description rides along only so one validator checks the name (17.2).
      const checked = validateScenarioMetaDraft({ name, description: existing.description });
      if (!checked.isValid) return { ok: false, reason: 'validation', errors: checked.errors };
      dispatch({ type: 'scenarioRenamed', id, name: checked.value.name });
      return OK;
    },
    [dispatch, latest]
  );

  const deleteScenario = useCallback(
    (id: string): void => {
      dispatch({ type: 'scenarioDeleted', id });
    },
    [dispatch]
  );

  const openInSimulator = useCallback(
    (id: string): void => {
      const scenario = latest.current.scenarios.find((candidate) => candidate.id === id);
      if (scenario === undefined) return;
      dispatch({
        type: 'workingLoaded',
        sourceScenarioId: id,
        overrides: scenario.applianceOverrides,
      });
    },
    [dispatch, latest]
  );

  return useMemo(
    () => ({ createScenario, renameScenario, deleteScenario, openInSimulator }),
    [createScenario, renameScenario, deleteScenario, openInSimulator]
  );
}
