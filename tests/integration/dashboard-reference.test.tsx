/**
 * Task 23.3: the Dashboard reference test (Requirements 29.11, 26.8, 3.5, 3.6, 37.4, D-25), with the
 * real provider, reducer, services and pages. Strings are asserted literally from the PRD reference
 * data and, after the deletion, derived from the domain summary and the Formatter for the remaining
 * Appliances. Deletion goes through the real Appliances page dialog (same provider as the Dashboard).
 *
 * jsdom has no layout, so every element gets a 400 × 300 `getBoundingClientRect` (tests only) for
 * Recharts, as in dashboard-page.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildBaselineSummary } from '@/domain/calculations';
import { formatCost, formatEnergy, formatShare } from '@/domain/formatting/format';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { AppliancesPage } from '@/pages/appliances-page';
import { DashboardPage } from '@/pages/dashboard-page';
import {
  CATEGORY_HEADING,
  CHARTS_HEADING,
  RANKING_HEADING,
  SUMMARY_HEADING,
} from '@/pages/dashboard-messages';
import { renderWithProviders } from '../support/render-with-providers';

const COST_TEXT = /^Rp\S+$/;
const text = (value: { kind: string; text?: string }): string => value.text ?? '';

let consoleSpies: MockInstance[] = [];
let rectSpy: MockInstance | null = null;

beforeEach(() => {
  rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 400, 300));
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined)
  );
});

afterEach(() => {
  const calls = consoleSpies.flatMap((spy) => spy.mock.calls);
  consoleSpies.forEach((spy) => {
    spy.mockRestore();
  });
  rectSpy?.mockRestore();
  expect(calls).toEqual([]);
});

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

function card(title: string): HTMLElement {
  const heading = within(section(SUMMARY_HEADING)).getByRole('heading', { level: 3, name: title });
  const element = heading.parentElement;
  if (element === null) throw new Error(`card "${title}" has no container`);
  return element;
}

function cardValue(title: string): string {
  const value = card(title).querySelector('p');
  if (value === null) throw new Error(`card "${title}" has no value`);
  return value.textContent ?? '';
}

function rowsOf(table: HTMLElement): string[][] {
  return within(table)
    .getAllByRole('row')
    .map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent ?? ''));
}

function rankingRows(): string[][] {
  return rowsOf(within(section(RANKING_HEADING)).getByRole('table')).slice(1);
}

function categoryRows(): string[][] {
  return rowsOf(within(section(CATEGORY_HEADING)).getByRole('table')).slice(1);
}

function summaryOf(data: PersistedData) {
  const outcome = buildBaselineSummary(data.appliances, data.settings);
  if (!outcome.ok) throw new Error('expected a valid summary');
  return outcome.value;
}

describe('Dashboard reference values (29.11, 26.8, D-25)', () => {
  it('shows the PRD totals, count and AC as the highest consumer', () => {
    renderWithProviders(<DashboardPage />);
    expect(cardValue('Total estimated energy (kWh)')).toBe('138,60 kWh');
    expect(cardValue('Total estimated cost')).toBe('Rp207.900');
    expect(cardValue('Appliance records')).toBe('3');
    const highest = card('Highest estimated consumer');
    expect(highest).toHaveTextContent('AC');
    expect(highest).toHaveTextContent('120,00 kWh · Rp180.000');
    expect(cardValue('Highest estimated consumer')).toBe('AC');
  });

  it('ranks AC, Laptop, LED lamp with the reference energy and cost', () => {
    renderWithProviders(<DashboardPage />);
    expect(rankingRows()).toEqual([
      ['1', 'AC', '120,00 kWh', 'Rp180.000'],
      ['2', 'Laptop', '15,60 kWh', 'Rp23.400'],
      ['3', 'LED lamp', '3,00 kWh', 'Rp4.500'],
    ]);
  });

  it('shows the category energy and the cost shares', () => {
    renderWithProviders(<DashboardPage />);
    expect(categoryRows()).toEqual([
      ['Cooling', '120,00 kWh', '86,6%'],
      ['Computing', '15,60 kWh', '11,3%'],
      ['Lighting', '3,00 kWh', '2,2%'],
    ]);
  });

  it('displays every cost without whitespace', () => {
    const { container } = renderWithProviders(<DashboardPage />);
    const costs = [cardValue('Total estimated cost'), ...rankingRows().map((row) => row[3] ?? '')];
    expect(costs).toHaveLength(4);
    for (const cost of costs) expect(cost).toMatch(COST_TEXT);
    expect(container.textContent).not.toMatch(/Rp\s/);
  });
});

describe('Deleting AC from the Demo_Data through the Appliances page (3.5, 3.6)', () => {
  it('updates the Dashboard totals, ranking, shares and chart tables', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <DashboardPage />
        <AppliancesPage />
      </>
    );
    const before = {
      energy: cardValue('Total estimated energy (kWh)'),
      cost: cardValue('Total estimated cost'),
      count: cardValue('Appliance records'),
    };
    expect(before).toEqual({ energy: '138,60 kWh', cost: 'Rp207.900', count: '3' });
    const chartsBefore = within(section(CHARTS_HEADING)).getAllByRole('table', { hidden: true });
    expect(chartsBefore).toHaveLength(3);
    for (const table of chartsBefore) expect(table).toHaveTextContent(/AC|Cooling/);

    await user.click(screen.getByRole('button', { name: 'Delete AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete appliance' }));

    const remaining = DEMO_DATA.appliances.filter((item) => item.name !== 'AC');
    expect(remaining.map((item) => item.name)).toEqual(['Laptop', 'LED lamp']);
    const expected = summaryOf({ ...DEMO_DATA, appliances: remaining });
    const expectedEnergy = text(formatEnergy(expected.totalEnergyKwh));
    const expectedCost = text(formatCost(expected.totalEstimatedCost));

    // Requirement 3.5 states these values for the remaining appliances.
    expect(expectedEnergy).toBe('18,60 kWh');
    expect(expectedCost).toBe('Rp27.900');
    expect(cardValue('Total estimated energy (kWh)')).toBe(expectedEnergy);
    expect(cardValue('Total estimated cost')).toBe(expectedCost);
    expect(cardValue('Total estimated cost')).toMatch(COST_TEXT);
    expect(cardValue('Appliance records')).toBe('2');
    expect(cardValue('Highest estimated consumer')).toBe('Laptop');
    expect(card('Highest estimated consumer')).toHaveTextContent('15,60 kWh · Rp23.400');

    expect(expectedEnergy).not.toBe(before.energy);
    expect(expectedCost).not.toBe(before.cost);

    const expectedRanking = expected.ranking.map((row) => [
      String(row.rank),
      row.name,
      text(formatEnergy(row.energyKwh)),
      text(formatCost(row.estimatedCost)),
    ]);
    expect(expectedRanking.map((row) => row[1])).toEqual(['Laptop', 'LED lamp']);
    expect(rankingRows()).toEqual(expectedRanking);
    for (const row of rankingRows()) expect(row[3]).toMatch(COST_TEXT);

    const expectedCategories = expected.categories.map((row) => [
      row.category,
      text(formatEnergy(row.energyKwh)),
      text(formatShare(row.sharePercent)),
    ]);
    expect(expectedCategories.map((row) => row[0])).toEqual(['Computing', 'Lighting']);
    expect(categoryRows()).toEqual(expectedCategories);
    expect(within(section(CATEGORY_HEADING)).queryByText('Cooling')).toBeNull();

    const chartsAfter = within(section(CHARTS_HEADING)).getAllByRole('table', { hidden: true });
    expect(chartsAfter).toHaveLength(3);
    for (const table of chartsAfter) {
      expect(table).not.toHaveTextContent(/AC|Cooling/);
      expect(table).toHaveTextContent(/Laptop|Computing/);
    }
  });
});
