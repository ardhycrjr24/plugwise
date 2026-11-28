import { DemoFlagContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';

/** True while the stored data is the untouched Demo_Data (26.9, 26.10). */
export function useIsDemoData(): boolean {
  return useRequiredContext(DemoFlagContext, 'useIsDemoData');
}
