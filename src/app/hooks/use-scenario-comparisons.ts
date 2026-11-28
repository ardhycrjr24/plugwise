import { useMemo } from 'react';
import { compareScenarios } from '@/domain/calculations';
import { useAppliances } from './use-appliances';
import { useScenarios } from './use-scenarios';
import { useSettings } from './use-settings';

/**
 * The Baseline compared with every saved Scenario (design §6.3). The Comparison_View and the
 * Simulator use the same calculator, so their numbers agree (18.5).
 */
export function useScenarioComparisons(): ReturnType<typeof compareScenarios> {
  const appliances = useAppliances();
  const scenarios = useScenarios();
  const settings = useSettings();
  return useMemo(
    () => compareScenarios(appliances, scenarios, settings),
    [appliances, scenarios, settings]
  );
}
