import { useMemo } from 'react';
import { compareScenario } from '@/domain/calculations';
import type { CalcOutcome, ComparisonResult } from '@/domain/models/calculation';
import { useAppliances } from './use-appliances';
import { useSettings } from './use-settings';
import { useWorkingScenario } from './use-working-scenario';

/**
 * The Working_Scenario compared with the Baseline (design §6.3). It reads only the Overrides;
 * use `useSimulatorView` to decide what the Simulator may show while inputs are invalid.
 */
export function useWorkingComparison(): CalcOutcome<ComparisonResult> {
  const appliances = useAppliances();
  const settings = useSettings();
  const { overrides } = useWorkingScenario();
  return useMemo(
    () => compareScenario(appliances, overrides, settings),
    [appliances, overrides, settings]
  );
}
