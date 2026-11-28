import { useMemo } from 'react';
import { buildBaselineSummary } from '@/domain/calculations';
import type { BaselineSummary, CalcOutcome } from '@/domain/models/calculation';
import { useAppliances } from './use-appliances';
import { useSettings } from './use-settings';

/** Baseline totals, ranking and categories (design §6.3). Recomputed only when its inputs change. */
export function useBaselineSummary(): CalcOutcome<BaselineSummary> {
  const appliances = useAppliances();
  const settings = useSettings();
  return useMemo(() => buildBaselineSummary(appliances, settings), [appliances, settings]);
}
