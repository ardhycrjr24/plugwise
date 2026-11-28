import {
  NOT_APPLICABLE_TEXT,
  formatLimitMessage,
  formatShare,
  type FormattedValue,
} from '@/domain/formatting/format';
import type { ChartRow, ChartSeries } from '@/domain/calculations/chart-data';
import type { GuardedNumber, GuardedPercentage } from '@/domain/models/calculation';

/** Shown where a Formatter result has no text (an `error` result). */
export const UNAVAILABLE_MARK = '—';

/** One bar of a chart. `valueLabel` is the Formatter text drawn next to the bar and in the tooltip. */
export interface PlotPoint {
  readonly label: string;
  readonly value: number;
  readonly valueLabel: string;
}

/** Plain text of a Formatter result; never empty and never "NaN", "undefined" or "null". */
export function displayText(value: FormattedValue): string {
  return value.kind === 'error' || value.text === '' ? UNAVAILABLE_MARK : value.text;
}

/** A cost share: `null` (total cost 0) is the Not_Applicable_Indicator, never "NaN%" (DP-24). */
export function formatCostShare(share: GuardedPercentage): FormattedValue {
  return share === null ? { kind: 'notApplicable', text: NOT_APPLICABLE_TEXT } : formatShare(share);
}

/** The out-of-range limit messages of a series, one per distinct limit (DP-27, A-59). */
export function limitNotices(rows: readonly { readonly value: GuardedNumber }[]): string[] {
  const limits = new Set<string>();
  const messages: string[] = [];
  for (const { value } of rows) {
    if (typeof value === 'object' && !limits.has(value.limit)) {
      limits.add(value.limit);
      messages.push(formatLimitMessage(value.limit));
    }
  }
  return messages;
}

/** Maps the plotted rows of a series to bars; the values are formatted, never recalculated. */
export function toPlotPoints<Row extends ChartRow>(
  series: ChartSeries<Row>,
  describe: (row: Row & { readonly value: number }) => string
): PlotPoint[] {
  return series.plotted.map((row) => ({
    label: row.label,
    value: row.value,
    valueLabel: describe(row),
  }));
}
