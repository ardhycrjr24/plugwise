import type { ChartRow, ChartSeries } from '@/domain/calculations/chart-data';
import { formatEnergy } from '@/domain/formatting/format';
import { ChartFigure } from './chart-figure';
import { displayText, limitNotices, toPlotPoints } from './chart-formatting';
import { HorizontalBarPlot } from './horizontal-bar-plot';

export const ENERGY_BY_APPLIANCE_TITLE = 'Estimated energy by appliance (kWh)';

export interface EnergyByApplianceChartProps {
  series: ChartSeries<ChartRow>;
}

/** Energy per Appliance in ranking order (14.1). */
export function EnergyByApplianceChart({ series }: EnergyByApplianceChartProps) {
  const points = toPlotPoints(series, (row) => displayText(formatEnergy(row.value)));
  return (
    <ChartFigure
      title={ENERGY_BY_APPLIANCE_TITLE}
      labelHeader="Appliance"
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
          color="var(--color-accent)"
        />
      )}
    </ChartFigure>
  );
}
