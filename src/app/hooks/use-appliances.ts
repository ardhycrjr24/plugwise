import type { Appliance } from '@/domain/models/appliance';
import { ApplianceContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/** The stored Appliances in the user's order. */
export function useAppliances(): readonly Appliance[] {
  return useRequiredContext(ApplianceContext, 'useAppliances');
}
