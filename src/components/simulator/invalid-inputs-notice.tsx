import { limitNotices } from '@/components/dashboard/chart-formatting';
import { DisplayValue } from '@/components/shared/display-value';
import { formatCost, formatEnergy } from '@/domain/formatting/format';
import type { ComparisonResult } from '@/domain/models/calculation';
import {
  BASELINE_TERM,
  COST_CARD_TITLE,
  ENERGY_CARD_TITLE,
  FIX_INPUTS_TO_COMPARE_MESSAGE,
} from '@/pages/simulator-messages';
import { ComparisonCard, ComparisonRow } from './comparison-summary';

export interface InvalidInputsNoticeProps {
  /** The only values of the `invalidInputs` view: no simulated value exists to show (16.10). */
  baseline: Pick<ComparisonResult, 'baselineEnergyKwh' | 'baselineEstimatedCost'>;
}

/**
 * Comparison area while any Simulator input is invalid (15.6, 16.10, D-17): the Baseline totals
 * stay and the notice stands in for every simulated value, difference, saving and percentage.
 */
export function InvalidInputsNotice({ baseline }: InvalidInputsNoticeProps) {
  // A Baseline total above a Calculation_Limit keeps its limit message in its own card (39.3).
  const energyNotices = limitNotices([{ value: baseline.baselineEnergyKwh }]);
  const costNotices = limitNotices([{ value: baseline.baselineEstimatedCost }]);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ComparisonCard title={ENERGY_CARD_TITLE}>
          <ComparisonRow term={BASELINE_TERM}>
            <DisplayValue value={formatEnergy(baseline.baselineEnergyKwh)} />
          </ComparisonRow>
          {energyNotices.map((notice) => (
            <p key={notice} className="col-span-2 text-sm text-ink-muted">
              {notice}
            </p>
          ))}
        </ComparisonCard>
        <ComparisonCard title={COST_CARD_TITLE}>
          <ComparisonRow term={BASELINE_TERM}>
            <DisplayValue value={formatCost(baseline.baselineEstimatedCost)} />
          </ComparisonRow>
          {costNotices.map((notice) => (
            <p key={notice} className="col-span-2 text-sm text-ink-muted">
              {notice}
            </p>
          ))}
        </ComparisonCard>
      </div>
      <p className="font-medium text-danger">{FIX_INPUTS_TO_COMPARE_MESSAGE}</p>
    </div>
  );
}
