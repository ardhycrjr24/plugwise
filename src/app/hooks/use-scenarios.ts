import type { Scenario } from '@/domain/models/scenario';
import { ScenarioContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/** The saved Scenarios in creation order (display sorting is the caller's job, DP-8). */
export function useScenarios(): readonly Scenario[] {
  return useRequiredContext(ScenarioContext, 'useScenarios');
}
