import type { ChartRow, ChartSeries } from '@/domain/calculations/chart-data';
import { formatEnergy } from '@/domain/formatting/format';
import { ChartFigure } from './chart-figure';
import { displayText, limitNotices, toPlotPoints } from './chart-formatting';
import { HorizontalBarPlot } from './horizontal-bar-plot';

export const CATEGORY_COMPARISON_TITLE = 'Estimated energy by category (kWh)';

export interface CategoryComparisonChartProps {
  series: ChartSeries<ChartRow>;
}

/** Energy per category that has at least one Appliance (14.3). */
export function CategoryComparisonChart({ series }: CategoryComparisonChartProps) {
  const points = toPlotPoints(series, (row) => displayText(formatEnergy(row.value)));
  return (
    <ChartFigure
      title={CATEGORY_COMPARISON_TITLE}
      labelHeader="Category"
      valueHeaders={['Estimated energy (kWh)']}
      rows={series.rows.map((row) => ({
        key: row.key,
        label: row.label,
        values: [formatEnergy(row.value)],
      }))}
      notices={limitNotices(series.rows)}
    >
      {points.length > 0 && (
        <HorizontalBarPlot
          points={points}
          seriesName="Estimated energy"
          axisTitle="Energy (kWh)"
          formatTick={(value) => displayText(formatEnergy(value))}
          color="var(--color-success)"
        />
      )}
    </ChartFigure>
  );
}
