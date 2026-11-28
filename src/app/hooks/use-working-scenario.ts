import type { WorkingScenario } from '@/domain/models/scenario';
import { SimulatorContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/** The ephemeral Working_Scenario of the Simulator (A-19). */
export function useWorkingScenario(): WorkingScenario {
  return useRequiredContext(SimulatorContext, 'useWorkingScenario');
}
