import type { CostChartRow, ChartSeries } from '@/domain/calculations/chart-data';
import { formatCost } from '@/domain/formatting/format';
import { ChartFigure } from './chart-figure';
import { displayText, formatCostShare, limitNotices, toPlotPoints } from './chart-formatting';
import { HorizontalBarPlot } from './horizontal-bar-plot';

export const COST_DISTRIBUTION_TITLE = 'Estimated cost distribution by appliance (IDR)';

export interface CostDistributionChartProps {
  series: ChartSeries<CostChartRow>;
}

/** Cost per Appliance and its share of the total cost, in ranking order (14.2). */
export function CostDistributionChart({ series }: CostDistributionChartProps) {
  const points = toPlotPoints(series, (row) => {
    const cost = displayText(formatCost(row.value));
    const share = formatCostShare(row.sharePercent);
    // A share without a number (total cost 0, out of range) stays in the table only.
    return share.kind === 'text' ? `${cost} (${share.text})` : cost;
  });
  return (
    <ChartFigure
      title={COST_DISTRIBUTION_TITLE}
      labelHeader="Appliance"
      valueHeaders={['Estimated cost (IDR)', 'Share of total estimated cost']}
      rows={series.rows.map((row) => ({
        key: row.key,
        label: row.label,
        values: [formatCost(row.value), formatCostShare(row.sharePercent)],
      }))}
      notices={limitNotices(series.rows)}
    >
      {points.length > 0 && (
        <HorizontalBarPlot
          points={points}
          seriesName="Estimated cost"
          axisTitle="Cost (IDR)"
          formatTick={(value) => displayText(formatCost(value))}
          color="var(--color-primary)"
        />
      )}
    </ChartFigure>
  );
}
