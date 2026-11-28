import { useMemo } from 'react';
import { useBaselineSummary } from '@/app/hooks/use-baseline-summary';
import { buildChartData } from '@/domain/calculations/chart-data';
import { CategoryComparisonChart } from './category-comparison-chart';
import { CostDistributionChart } from './cost-distribution-chart';
import { EnergyByApplianceChart } from './energy-by-appliance-chart';

export const CHARTS_UNAVAILABLE_MESSAGE =
  'Charts are unavailable because the stored values are not valid.';

/** The three Dashboard charts, built from the Baseline summary (14.1–14.4, 14.9). */
export function DashboardCharts() {
  const outcome = useBaselineSummary();
  const data = useMemo(() => (outcome.ok ? buildChartData(outcome.value) : null), [outcome]);
  if (data === null) {
    return <p className="text-ink-muted">{CHARTS_UNAVAILABLE_MESSAGE}</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      <EnergyByApplianceChart series={data.energyByAppliance} />
      <CostDistributionChart series={data.costByAppliance} />
      <CategoryComparisonChart series={data.energyByCategory} />
    </div>
  );
}
