import type { ElectricitySettings } from '@/domain/models/settings';
import { SettingsContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/** The stored Electricity_Settings. */
export function useSettings(): ElectricitySettings {
  return useRequiredContext(SettingsContext, 'useSettings');
}
