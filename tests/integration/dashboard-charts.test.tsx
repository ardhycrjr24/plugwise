/**
 * Task 23.1: the three Dashboard charts and their text alternatives (14.1–14.9, 33.11).
 *
 * jsdom has no layout, so `ResponsiveContainer` measures 0 × 0 and draws nothing. This file gives
 * every element a 400 × 300 `getBoundingClientRect` (tests only; restored after each test), and
 * `tests/setup.ts` supplies a no-op `ResizeObserver`. Visual checks (colors, label overlap) are
 * left to the Playwright tests.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { useApplianceService } from '@/app/hooks/use-appliance-service';
import { DashboardCharts } from '@/components/dashboard/dashboard-charts';
import {
  COST_DISTRIBUTION_TITLE,
  CostDistributionChart,
} from '@/components/dashboard/cost-distribution-chart';
import { ENERGY_BY_APPLIANCE_TITLE } from '@/components/dashboard/energy-by-appliance-chart';
import { CATEGORY_COMPARISON_TITLE } from '@/components/dashboard/category-comparison-chart';
import {
  CHART_GRAPHIC_SCROLL_CLASSES,
  NO_APPLIANCES_CHART_MESSAGE,
} from '@/components/dashboard/chart-figure';
import { buildBaselineSummary } from '@/domain/calculations';
import {
  buildChartData,
  type ChartSeries,
  type CostChartRow,
} from '@/domain/calculations/chart-data';
import { NOT_APPLICABLE_TEXT, OUT_OF_RANGE_TEXT } from '@/domain/formatting/format';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { renderWithProviders } from '../support/render-with-providers';

const FORBIDDEN = /NaN|Infinity|undefined|null/;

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

function figureNamed(name: string): HTMLElement {
  return screen.getByRole('figure', { name });
}

/** Recharts splits SVG text at spaces into separate tspans, so compare without whitespace. */
function compact(text: string | null | undefined): string {
  return (text ?? '').replace(/\s/g, '');
}

function tableRows(figure: HTMLElement): string[][] {
  return within(figure)
    .getAllByRole('row')
    .map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent ?? ''));
}

function appliance(id: string, name: string, powerWatts: number): Appliance {
  return {
    id,
    name,
    category: 'Other',
    powerWatts,
    hoursPerDay: 1,
    daysPerPeriod: 30,
    quantity: 1,
  };
}

function dataWith(appliances: Appliance[], tariffPerKwh = 1500): PersistedData {
  return {
    ...DEMO_DATA,
    appliances,
    settings: { ...DEMO_DATA.settings, tariffPerKwh },
  };
}

describe('DashboardCharts with the demo data', () => {
  it('shows three named figures with estimate titles and units', () => {
    const { container } = renderWithProviders(<DashboardCharts />);
    for (const title of [
      ENERGY_BY_APPLIANCE_TITLE,
      COST_DISTRIBUTION_TITLE,
      CATEGORY_COMPARISON_TITLE,
    ]) {
      expect(figureNamed(title)).toBeInTheDocument();
      expect(screen.getByText(title)).toBeVisible();
    }
    expect(ENERGY_BY_APPLIANCE_TITLE).toMatch(/Estimated.*\(kWh\)/);
    expect(COST_DISTRIBUTION_TITLE).toMatch(/Estimated.*\(IDR\)/);
    expect(CATEGORY_COMPARISON_TITLE).toMatch(/Estimated.*\(kWh\)/);
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });

  it('lists every data point with rank, name and Formatter text, in ranking order', () => {
    renderWithProviders(<DashboardCharts />);
    expect(tableRows(figureNamed(ENERGY_BY_APPLIANCE_TITLE))).toEqual([
      ['Appliance', 'Estimated energy (kWh)'],
      ['1. AC', '120,00 kWh'],
      ['2. Laptop', '15,60 kWh'],
      ['3. LED lamp', '3,00 kWh'],
    ]);
    expect(tableRows(figureNamed(COST_DISTRIBUTION_TITLE))).toEqual([
      ['Appliance', 'Estimated cost (IDR)', 'Share of total estimated cost'],
      ['1. AC', 'Rp180.000', '86,6%'],
      ['2. Laptop', 'Rp23.400', '11,3%'],
      ['3. LED lamp', 'Rp4.500', '2,2%'],
    ]);
    expect(tableRows(figureNamed(CATEGORY_COMPARISON_TITLE))).toEqual([
      ['Category', 'Estimated energy (kWh)'],
      ['Cooling', '120,00 kWh'],
      ['Computing', '15,60 kWh'],
      ['Lighting', '3,00 kWh'],
    ]);
  });

  it('gives each table a caption and column/row header scopes', () => {
    renderWithProviders(<DashboardCharts />);
    const table = within(figureNamed(ENERGY_BY_APPLIANCE_TITLE)).getByRole('table', {
      name: `Data table: ${ENERGY_BY_APPLIANCE_TITLE}`,
    });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(2);
    expect(within(table).getAllByRole('rowheader')).toHaveLength(3);
    for (const header of table.querySelectorAll('th')) {
      expect(header.getAttribute('scope')).toMatch(/^(col|row)$/);
    }
  });

  it('hides the graphic from assistive technology and exposes no focusable chart element', () => {
    renderWithProviders(<DashboardCharts />);
    for (const title of [
      ENERGY_BY_APPLIANCE_TITLE,
      COST_DISTRIBUTION_TITLE,
      CATEGORY_COMPARISON_TITLE,
    ]) {
      const figure = figureNamed(title);
      const hidden = figure.querySelector('[aria-hidden="true"]');
      expect(hidden).not.toBeNull();
      expect(hidden?.querySelector('svg, .recharts-wrapper')).not.toBeNull();
      expect(hidden?.querySelector('[tabindex]:not([tabindex="-1"])')).toBeNull();
      expect(figure.querySelector('table')?.closest('[aria-hidden="true"]')).toBeNull();
    }
  });

  it('draws the value labels and axis titles through the Formatter', () => {
    renderWithProviders(<DashboardCharts />);
    const energy = figureNamed(ENERGY_BY_APPLIANCE_TITLE);
    const graphic = energy.querySelector('[aria-hidden="true"]');
    expect(compact(graphic?.textContent)).toContain(compact('Energy (kWh)'));
    expect(compact(graphic?.textContent)).toContain(compact('1. AC'));
    expect(compact(graphic?.textContent)).toContain(compact('120,00 kWh'));
    const cost = figureNamed(COST_DISTRIBUTION_TITLE).querySelector('[aria-hidden="true"]');
    expect(compact(cost?.textContent)).toContain(compact('Cost (IDR)'));
    expect(compact(cost?.textContent)).toContain(compact('Rp180.000 (86,6%)'));
  });

  it('matches the chart data built from the same summary', () => {
    renderWithProviders(<DashboardCharts />);
    const summary = buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings);
    if (!summary.ok) throw new Error('demo data must be valid');
    const data = buildChartData(summary.value);
    const labels = tableRows(figureNamed(ENERGY_BY_APPLIANCE_TITLE))
      .slice(1)
      .map((row) => row[0]);
    expect(labels).toEqual(data.energyByAppliance.rows.map((row) => row.label));
  });
});

describe('DashboardCharts edge cases', () => {
  it('replaces each chart with the empty-state message when no appliance exists (14.5)', () => {
    const { container } = renderWithProviders(<DashboardCharts />, { data: dataWith([]) });
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByText(NO_APPLIANCES_CHART_MESSAGE)).toHaveLength(3);
    expect(container.querySelector('svg, .recharts-wrapper')).toBeNull();
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });

  it('shows Not_Applicable cost shares when the total cost is zero', () => {
    const { container } = renderWithProviders(<DashboardCharts />, {
      data: dataWith([appliance('a', 'Fan', 50), appliance('b', 'Lamp', 10)], 0),
    });
    const rows = tableRows(figureNamed(COST_DISTRIBUTION_TITLE));
    expect(rows.slice(1)).toEqual([
      ['1. Fan', 'Rp0', NOT_APPLICABLE_TEXT],
      ['2. Lamp', 'Rp0', NOT_APPLICABLE_TEXT],
    ]);
    expect(container.textContent).not.toMatch(FORBIDDEN);
    expect(container.textContent).not.toMatch(/NaN%/);
  });

  it('tells apart appliances with the same name by rank prefix (A-30)', () => {
    renderWithProviders(<DashboardCharts />, {
      data: dataWith([appliance('a', 'Fan', 50), appliance('b', 'Fan', 20)]),
    });
    const labels = tableRows(figureNamed(ENERGY_BY_APPLIANCE_TITLE))
      .slice(1)
      .map((row) => row[0]);
    expect(labels).toEqual(['1. Fan', '2. Fan']);
    const graphic = figureNamed(ENERGY_BY_APPLIANCE_TITLE).querySelector('[aria-hidden="true"]');
    expect(compact(graphic?.textContent)).toContain(compact('1. Fan'));
    expect(compact(graphic?.textContent)).toContain(compact('2. Fan'));
  });

  it('keeps every appliance in the chart and table without a top-N cut (DP-24)', () => {
    const many = Array.from({ length: 40 }, (_, index) =>
      appliance(`id-${index}`, `Device ${index + 1}`, 10 + index)
    );
    renderWithProviders(<DashboardCharts />, { data: dataWith(many) });
    const rows = tableRows(figureNamed(ENERGY_BY_APPLIANCE_TITLE));
    expect(rows).toHaveLength(41);
    expect(rows[1]?.[0]).toBe('1. Device 40');
    expect(rows[40]?.[0]).toBe('40. Device 1');
    const graphic = figureNamed(ENERGY_BY_APPLIANCE_TITLE).querySelector('.recharts-wrapper');
    expect(graphic).not.toBeNull();
  });

  describe('vertical scrolling of the graphic (design §8.5)', () => {
    // jsdom has no layout: these assert class tokens and DOM structure only. Real scrolling and
    // rendered heights need Playwright.
    function renderMany(count: number): HTMLElement {
      const many = Array.from({ length: count }, (_, index) =>
        appliance(`id-${index}`, `Device ${index + 1}`, 10 + index)
      );
      renderWithProviders(<DashboardCharts />, { data: dataWith(many) });
      return figureNamed(ENERGY_BY_APPLIANCE_TITLE);
    }

    function graphicOf(figure: HTMLElement): HTMLElement {
      const graphic = figure.querySelector<HTMLElement>('[data-chart-graphic]');
      if (!graphic) throw new Error('graphic container missing');
      return graphic;
    }

    it.each([1, 3])('keeps a small dataset (%i rows) free of a tab stop', (count) => {
      const figure = renderMany(count);
      const graphic = graphicOf(figure);
      expect(graphic).toHaveAttribute('aria-hidden', 'true');
      expect(graphic).toHaveAttribute('tabindex', '-1');
      expect(graphic).not.toHaveAttribute('role');
      expect(tableRows(figure)).toHaveLength(count + 1);
      expect(within(figure).queryByRole('region')).toBeNull();
    });

    it.each([40, 200])('scrolls %i rows inside the graphic and keeps all rows', (count) => {
      const figure = renderMany(count);
      const graphic = graphicOf(figure);
      for (const token of CHART_GRAPHIC_SCROLL_CLASSES.split(' ')) {
        expect(graphic).toHaveClass(token);
      }
      expect(graphic).toHaveClass('max-h-96', 'overflow-y-auto');
      expect(graphic.querySelector('.recharts-wrapper')).not.toBeNull();

      const rows = tableRows(figure);
      expect(rows).toHaveLength(count + 1);
      expect(rows[1]?.[0]).toBe(`1. Device ${count}`);
      expect(rows[count]?.[0]).toBe(`${count}. Device 1`);
      const labels = rows.slice(1).map((row) => row[0]);
      expect(labels).toEqual(
        Array.from({ length: count }, (_, i) => `${i + 1}. Device ${count - i}`)
      );
    });

    it('keeps the text-alternative table accessible and outside the scroll container', () => {
      const figure = renderMany(40);
      const graphic = graphicOf(figure);
      const table = within(figure).getByRole('table', {
        name: `Data table: ${ENERGY_BY_APPLIANCE_TITLE}`,
      });
      expect(graphic.contains(table)).toBe(false);
      expect(table.closest('[aria-hidden="true"]')).toBeNull();
      expect(table.closest('[data-chart-graphic]')).toBeNull();
      expect(graphic).toHaveAttribute('tabindex', '-1');
      expect(graphic.querySelector('[tabindex]:not([tabindex="-1"])')).toBeNull();
    });
  });

  it('shows a message instead of charts when the stored values are invalid', () => {
    const invalid: Appliance = { ...appliance('x', 'Bad', 10), powerWatts: -1 };
    const { container } = renderWithProviders(<DashboardCharts />, { data: dataWith([invalid]) });
    expect(screen.queryByRole('figure')).toBeNull();
    expect(container.textContent).toContain('Charts are unavailable');
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });

  it('recalculates when an appliance is added without a reload (14.9)', () => {
    function AddButton() {
      const service = useApplianceService();
      return (
        <button
          type="button"
          onClick={() => {
            service.addAppliance({
              name: 'Fan',
              category: 'Cooling',
              powerWatts: '100',
              hoursPerDay: '10',
              daysPerPeriod: '30',
              quantity: '1',
              description: '',
            });
          }}
        >
          Add test fan
        </button>
      );
    }
    renderWithProviders(
      <>
        <AddButton />
        <DashboardCharts />
      </>
    );
    expect(tableRows(figureNamed(ENERGY_BY_APPLIANCE_TITLE))).toHaveLength(4);
    act(() => {
      screen.getByRole('button', { name: 'Add test fan' }).click();
    });
    const rows = tableRows(figureNamed(ENERGY_BY_APPLIANCE_TITLE));
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row[0])).toContain('2. Fan');
    expect(rows.map((row) => row[1])).toContain('30,00 kWh');
    expect(tableRows(figureNamed(COST_DISTRIBUTION_TITLE))).toHaveLength(5);
  });
});

describe('out-of-range points', () => {
  const outOfRange = {
    kind: 'outOfRange',
    limit: 'maxCostIdr',
    field: 'applianceEstimatedCost',
  } as const;
  const series: ChartSeries<CostChartRow> = {
    rows: [
      { key: 'a', label: '1. Big', value: outOfRange, sharePercent: outOfRange },
      { key: 'b', label: '2. Small', value: 1000, sharePercent: null },
    ],
    plotted: [{ key: 'b', label: '2. Small', value: 1000, sharePercent: null }],
  };

  it('omits the point from the graphic, keeps its table row and shows the limit message', () => {
    const { container } = render(<CostDistributionChart series={series} />);
    const figure = figureNamed(COST_DISTRIBUTION_TITLE);
    expect(tableRows(figure).slice(1)).toEqual([
      ['1. Big', OUT_OF_RANGE_TEXT, OUT_OF_RANGE_TEXT],
      ['2. Small', 'Rp1.000', NOT_APPLICABLE_TEXT],
    ]);
    expect(
      within(figure).getByText(/Estimated cost exceeds the calculation limit of Rp/)
    ).toBeVisible();
    const graphic = figure.querySelector('[aria-hidden="true"]');
    expect(compact(graphic?.textContent)).toContain(compact('2. Small'));
    expect(compact(graphic?.textContent)).not.toContain(compact('1. Big'));
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });

  it('draws no graphic when every point is out of range', () => {
    const onlyOutOfRange: ChartSeries<CostChartRow> = { rows: [series.rows[0]!], plotted: [] };
    render(<CostDistributionChart series={onlyOutOfRange} />);
    const figure = figureNamed(COST_DISTRIBUTION_TITLE);
    expect(figure.querySelector('.recharts-wrapper')).toBeNull();
    expect(within(figure).getAllByRole('row')).toHaveLength(2);
  });
});
