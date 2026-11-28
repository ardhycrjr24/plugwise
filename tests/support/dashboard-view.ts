/**
 * Reads the Dashboard the way a user sees it and derives what it must show from the domain summary
 * and the Formatter (Task 24.2). The page must be displayed (`goTo('#/dashboard', 'Dashboard')`).
 * Nothing here replaces production code.
 */
import { screen, within } from '@testing-library/react';
import { buildBaselineSummary } from '@/domain/calculations';
import { buildChartData } from '@/domain/calculations/chart-data';
import {
  NOT_APPLICABLE_TEXT,
  formatCost,
  formatEnergy,
  formatShare,
  type FormattedValue,
} from '@/domain/formatting/format';
import type { GuardedPercentage } from '@/domain/models/calculation';
import type { PersistedData } from '@/domain/models/data-set';
import { COST_DISTRIBUTION_TITLE } from '@/components/dashboard/cost-distribution-chart';
import {
  CATEGORY_HEADING,
  CHARTS_HEADING,
  RANKING_HEADING,
  SUMMARY_HEADING,
} from '@/pages/dashboard-messages';

export function formattedText(value: FormattedValue): string {
  if (value.kind === 'error') throw new Error('The Formatter returned an error value');
  return value.text;
}

export interface DashboardView {
  readonly energy: string;
  readonly cost: string;
  readonly count: string;
  readonly ranking: string[][];
  readonly categories: string[][];
  readonly costChart: string[][];
}

const section = (name: string): HTMLElement => screen.getByRole('region', { name });

function cardValue(title: string): string {
  const heading = within(section(SUMMARY_HEADING)).getByRole('heading', { level: 3, name: title });
  const value = heading.parentElement?.querySelector('p') ?? null;
  if (value === null) throw new Error(`card "${title}" has no value`);
  return value.textContent ?? '';
}

function rowsOf(table: HTMLElement): string[][] {
  return within(table)
    .getAllByRole('row')
    .map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent ?? ''));
}

/** Body rows of the only table in `heading`'s section, or none while the section is empty. */
function bodyRows(heading: string): string[][] {
  const tables = within(section(heading)).queryAllByRole('table', { hidden: true });
  const [table] = tables;
  return table === undefined ? [] : rowsOf(table).slice(1);
}

export function readDashboard(): DashboardView {
  const costTables = within(section(CHARTS_HEADING)).queryAllByRole('table', {
    name: `Data table: ${COST_DISTRIBUTION_TITLE}`,
    hidden: true,
  });
  const [costTable] = costTables;
  return {
    energy: cardValue('Total estimated energy (kWh)'),
    cost: cardValue('Total estimated cost'),
    count: cardValue('Appliance records'),
    ranking: bodyRows(RANKING_HEADING),
    categories: bodyRows(CATEGORY_HEADING),
    costChart: costTable === undefined ? [] : rowsOf(costTable).slice(1),
  };
}

const shareText = (share: GuardedPercentage): string =>
  share === null ? NOT_APPLICABLE_TEXT : formattedText(formatShare(share));

/** What the Dashboard must show for `data` (at least one appliance), from the domain and Formatter. */
export function expectedDashboard(data: PersistedData): DashboardView {
  const outcome = buildBaselineSummary(data.appliances, data.settings);
  if (!outcome.ok) throw new Error('expected a valid summary');
  const summary = outcome.value;
  return {
    energy: formattedText(formatEnergy(summary.totalEnergyKwh)),
    cost: formattedText(formatCost(summary.totalEstimatedCost)),
    count: String(summary.applianceCount),
    ranking: summary.ranking.map((row) => [
      String(row.rank),
      row.name,
      formattedText(formatEnergy(row.energyKwh)),
      formattedText(formatCost(row.estimatedCost)),
    ]),
    categories: summary.categories.map((row) => [
      row.category,
      formattedText(formatEnergy(row.energyKwh)),
      shareText(row.sharePercent),
    ]),
    costChart: buildChartData(summary).costByAppliance.rows.map((row) => [
      row.label,
      formattedText(formatCost(row.value)),
      shareText(row.sharePercent),
    ]),
  };
}
