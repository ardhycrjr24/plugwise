import { useMemo } from 'react';
import { selectSimulatorView, type SimulatorView } from '../state/simulator-view';
import { useAppliances } from './use-appliances';
import { useIsDemoData } from './use-is-demo-data';
import { useScenarios } from './use-scenarios';
import { useSettings } from './use-settings';
import { useWorkingScenario } from './use-working-scenario';

/**
 * What the Simulator comparison area and save controls may show (design §6.3, OD-20): one of
 * `invalidInputs`, `unavailable` or `ready`.
 */
export function useSimulatorView(): SimulatorView {
  const appliances = useAppliances();
  const settings = useSettings();
  const scenarios = useScenarios();
  const isDemoData = useIsDemoData();
  const working = useWorkingScenario();
  return useMemo(
    () => selectSimulatorView({ data: { appliances, settings, scenarios, isDemoData }, working }),
    [appliances, settings, scenarios, isDemoData, working]
  );
}
