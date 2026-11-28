/**
 * Chart data for the Dashboard (design §8.5; requirements 14.1–14.4, 14.6, 14.8, 3.6; design
 * defaults DP-8, DP-24, DP-27; deferred assumptions A-30, A-59).
 *
 * Pure and total for inputs within its declared types (design §4.4.1, OD-07). Every value is copied
 * from the `BaselineSummary`, never recalculated, so chart, ranking and totals agree (14.4).
 * Nothing is rounded (39.4).
 *
 * The design says only that `buildChartData(summary)` is pure and what the points contain. The
 * type names below are not defined in the design; they carry exactly the three data sets of
 * 14.1–14.3, the visible labels of 14.8 (DP-24) and the out-of-range rule of DP-27.
 */
import type { BaselineSummary, GuardedNumber, GuardedPercentage } from '../models/calculation';

/** One data point. `value` may be out of range; such a point stays a row but is not plotted. */
export interface ChartRow {
  /** Appliance id or category name; unique within its chart. */
  readonly key: string;
  /** Visible label naming the data point (14.8): `"1. AC"` for Appliances, the category name otherwise. */
  readonly label: string;
  readonly value: GuardedNumber;
}

/** A point of the cost chart: the cost and its share of the total cost (14.2, DP-24). */
export interface CostChartRow extends ChartRow {
  /** `null` when the total cost is 0. */
  readonly sharePercent: GuardedPercentage;
}

/** A row whose value is a number, so a chart can draw it. */
export type PlottedRow<Row extends ChartRow> = Row & { readonly value: number };

/** The data of one chart. */
export interface ChartSeries<Row extends ChartRow> {
  /** Every data point in display order: the data of the text alternative (14.6). */
  readonly rows: readonly Row[];
  /** The rows with a numeric value, in the same order. Out-of-range points are omitted (DP-27). */
  readonly plotted: readonly PlottedRow<Row>[];
}

export interface ChartData {
  /** 14.1: one point per Appliance, in ranking order. */
  readonly energyByAppliance: ChartSeries<ChartRow>;
  /** 14.2: one point per Appliance, in ranking order. */
  readonly costByAppliance: ChartSeries<CostChartRow>;
  /** 14.3: one point per non-empty category, in category order (DP-8). */
  readonly energyByCategory: ChartSeries<ChartRow>;
}

function isPlotted<Row extends ChartRow>(row: Row): row is PlottedRow<Row> {
  return typeof row.value === 'number';
}

function toSeries<Row extends ChartRow>(rows: readonly Row[]): ChartSeries<Row> {
  return { rows, plotted: rows.filter(isPlotted) };
}

/**
 * Builds the three chart data sets from a Baseline summary (14.1–14.4).
 *
 * Rank-prefixed labels (`"{rank}. {name}"`) tell apart Appliances that share a name (A-30).
 * Ranking order and category order are those of the summary. Values are the summary's own, so the
 * points of 14.1 and 14.2 sum to the totals of 13.1 and 13.2 and the category points equal the
 * category totals of 13.7.
 *
 * @param summary - the result of `buildBaselineSummary`
 */
export function buildChartData(summary: BaselineSummary): ChartData {
  const energyRows: ChartRow[] = summary.ranking.map((estimate) => ({
    key: estimate.applianceId,
    label: `${estimate.rank}. ${estimate.name}`,
    value: estimate.energyKwh,
  }));
  const costRows: CostChartRow[] = summary.ranking.map((estimate) => ({
    key: estimate.applianceId,
    label: `${estimate.rank}. ${estimate.name}`,
    value: estimate.estimatedCost,
    sharePercent: estimate.costSharePercent,
  }));
  const categoryRows: ChartRow[] = summary.categories.map((estimate) => ({
    key: estimate.category,
    label: estimate.category,
    value: estimate.energyKwh,
  }));
  return {
    energyByAppliance: toSeries(energyRows),
    costByAppliance: toSeries(costRows),
    energyByCategory: toSeries(categoryRows),
  };
}
