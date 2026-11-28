import type { WorkingScenario } from '@/domain/models/scenario';

/**
 * The empty Working_Scenario (A-19). It is a shared constant: the reducer never mutates state, so
 * sharing is safe and lets `withWorking` detect "already empty" by identity.
 *
 * It lives in `src/lib` so that `src/app/state` and `src/services` (which must not import
 * `src/app` at runtime, design §2.1) hand out the very same object.
 */
export const EMPTY_WORKING: WorkingScenario = {
  sourceScenarioId: null,
  overrides: {},
  invalidInputs: {},
  resetCounter: 0,
};
