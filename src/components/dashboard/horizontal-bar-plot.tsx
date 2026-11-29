import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { PlotPoint } from './chart-formatting';

const MIN_PLOT_HEIGHT_PX = 160;
const ROW_HEIGHT_PX = 32;
const AXIS_HEIGHT_PX = 48;
const LABEL_AXIS_WIDTH_PX = 120;
const VALUE_LABEL_MARGIN_PX = 120;
/** Used until the container is measured, so the first paint has a stable height (no layout shift). */
const INITIAL_WIDTH_PX = 320;

function tooltipText(payload: unknown): string {
  if (typeof payload === 'object' && payload !== null && 'valueLabel' in payload) {
    return typeof payload.valueLabel === 'string' ? payload.valueLabel : '';
  }
  return '';
}

export interface HorizontalBarPlotProps {
  points: readonly PlotPoint[];
  /** Name of the measure, used by the tooltip, e.g. "Estimated energy". */
  seriesName: string;
  /** X axis title with its unit, e.g. "Energy (kWh)". */
  axisTitle: string;
  /** Formats an axis tick through the Formatter. */
  formatTick: (value: number) => string;
  /** A design token such as `var(--color-accent)`. */
  color: string;
}

/**
 * Horizontal bar chart (design §8.5). Each bar carries a visible rank/name label on the Y axis and
 * a formatted value label, so no bar is told apart by color alone (14.8). Height is
 * `max(160, 32 × points)` plus the axis.
 */
export function HorizontalBarPlot({
  points,
  seriesName,
  axisTitle,
  formatTick,
  color,
}: HorizontalBarPlotProps) {
  const height = Math.max(MIN_PLOT_HEIGHT_PX, ROW_HEIGHT_PX * points.length) + AXIS_HEIGHT_PX;
  return (
    <ResponsiveContainer
      width="100%"
      height={height}
      initialDimension={{ width: INITIAL_WIDTH_PX, height }}
    >
      <BarChart
        data={[...points]}
        layout="vertical"
        accessibilityLayer={false}
        margin={{ top: 4, right: VALUE_LABEL_MARGIN_PX, bottom: 4, left: 0 }}
      >
        <XAxis
          type="number"
          domain={[0, 'auto']}
          tickCount={3}
          tickFormatter={formatTick}
          stroke="currentColor"
          // Offset 0 keeps the title inside the viewBox: Recharts anchors its bottom edge at the
          // axis bottom, and a negative offset pushed the descenders of "gy" 3 px past the svg.
          label={{ value: axisTitle, position: 'insideBottom', offset: 0, fill: 'currentColor' }}
          height={AXIS_HEIGHT_PX}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={LABEL_AXIS_WIDTH_PX}
          interval={0}
          stroke="currentColor"
          tick={{ fill: 'currentColor' }}
        />
        <Tooltip
          cursor={false}
          formatter={(_value, _name, item) => tooltipText(item.payload)}
          contentStyle={{
            backgroundColor: 'var(--color-surface-2)',
            borderColor: 'var(--color-line-strong)',
            color: 'var(--color-ink)',
          }}
          itemStyle={{ color: 'var(--color-ink)' }}
        />
        <Bar dataKey="value" name={seriesName} fill={color} isAnimationActive={false}>
          <LabelList dataKey="valueLabel" position="right" fill="currentColor" />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
