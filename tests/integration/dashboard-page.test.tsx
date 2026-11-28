/**
 * Task 23.2: the Dashboard page (Requirements 13, 14, 12.1, 12.2, 7.6), rendered with the real
 * provider, reducer and hooks. Expected values come from the domain summary and Formatter computed
 * from the same inputs; the PRD Demo_Data strings are additionally asserted literally. The full
 * reference test belongs to Task 23.3.
 *
 * jsdom has no layout, so every element gets a 400 × 300 `getBoundingClientRect` (tests only) for
 * Recharts, as in dashboard-charts.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAppliances } from '@/app/hooks';
import { useApplianceService } from '@/app/hooks/use-appliance-service';
import { buildBaselineSummary } from '@/domain/calculations';
import {
  OUT_OF_RANGE_TEXT,
  formatCost,
  formatEnergy,
  formatShare,
} from '@/domain/formatting/format';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { EXAMPLE_TARIFF_TEXT } from '@/components/shared/example-tariff-notice';
import { DEMO_DATA_LABEL_TEXT } from '@/components/shared/demo-data-label';
import {
  DISCLAIMER_ESTIMATE_STATEMENT,
  DISCLAIMER_POWER_STATEMENT,
  DISCLAIMER_SAVINGS_STATEMENT,
} from '@/components/shared/disclaimer';
import { DashboardPage } from '@/pages/dashboard-page';
import {
  ADD_APPLIANCE_LABEL,
  CATEGORY_HEADING,
  CHARTS_HEADING,
  NO_APPLIANCES_MESSAGE,
  QUICK_SIMULATION_LABEL,
  RANKING_HEADING,
  SUMMARY_HEADING,
  SUMMARY_UNAVAILABLE_MESSAGE,
} from '@/pages/dashboard-messages';
import { APPLIANCE_ADDED_MESSAGE } from '@/pages/appliances-messages';
import { renderWithProviders } from '../support/render-with-providers';

const FORBIDDEN = /NaN|Infinity|undefined|null/;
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

function appliance(id: string, name: string, powerWatts: number, extra: Partial<Appliance> = {}) {
  return {
    id,
    name,
    category: 'Other',
    powerWatts,
    hoursPerDay: 1,
    daysPerPeriod: 30,
    quantity: 1,
    ...extra,
  } satisfies Appliance;
}

function dataWith(appliances: Appliance[], overrides: Partial<PersistedData> = {}): PersistedData {
  return { ...DEMO_DATA, appliances, ...overrides };
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

function rowsOf(table: HTMLElement): string[][] {
  return within(table)
    .getAllByRole('row')
    .map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent ?? ''));
}

function summaryOf(data: PersistedData) {
  const outcome = buildBaselineSummary(data.appliances, data.settings);
  if (!outcome.ok) throw new Error('expected a valid summary');
  return outcome.value;
}

describe('Dashboard with the demo data', () => {
  it('shows the PRD totals, count and highest consumer', () => {
    const { container } = renderWithProviders(<DashboardPage />);
    const summary = summaryOf(DEMO_DATA);
    const cards = section(SUMMARY_HEADING);
    expect(text(formatEnergy(summary.totalEnergyKwh))).toBe('138,60 kWh');
    expect(text(formatCost(summary.totalEstimatedCost))).toBe('Rp207.900');
    expect(within(cards).getByText(text(formatEnergy(summary.totalEnergyKwh)))).toBeVisible();
    expect(within(cards).getByText(text(formatCost(summary.totalEstimatedCost)))).toBeVisible();
    expect(within(cards).getByText('Estimated for 30 days (billing period)')).toBeVisible();
    expect(within(cards).getByText(String(summary.applianceCount))).toBeVisible();
    expect(summary.applianceCount).toBe(3);
    expect(within(cards).getByText('AC')).toBeVisible();
    expect(
      within(cards).getByText(
        (_, element) => element?.tagName === 'P' && element.textContent === '120,00 kWh · Rp180.000'
      )
    ).toBeVisible();
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });

  it('lists every appliance in ranking order with rank, energy and cost', () => {
    renderWithProviders(<DashboardPage />);
    const summary = summaryOf(DEMO_DATA);
    const table = within(section(RANKING_HEADING)).getByRole('table');
    const expected = summary.ranking.map((row) => [
      String(row.rank),
      row.name,
      text(formatEnergy(row.energyKwh)),
      text(formatCost(row.estimatedCost)),
    ]);
    expect(rowsOf(table).slice(1)).toEqual(expected);
    expect(expected.map((row) => row[1])).toEqual(['AC', 'Laptop', 'LED lamp']);
    expect(rowsOf(table)[0]).toEqual([
      'Rank',
      'Appliance',
      'Estimated energy (kWh)',
      'Estimated cost',
    ]);
  });

  it('lists each non-empty category with energy and share', () => {
    renderWithProviders(<DashboardPage />);
    const summary = summaryOf(DEMO_DATA);
    const table = within(section(CATEGORY_HEADING)).getByRole('table');
    const expected = summary.categories.map((row) => [
      row.category,
      text(formatEnergy(row.energyKwh)),
      text(formatShare(row.sharePercent)),
    ]);
    expect(rowsOf(table).slice(1)).toEqual(expected);
    expect(expected).toEqual([
      ['Cooling', '120,00 kWh', '86,6%'],
      ['Computing', '15,60 kWh', '11,3%'],
      ['Lighting', '3,00 kWh', '2,2%'],
    ]);
  });

  it('shows the three charts with their text alternatives', () => {
    renderWithProviders(<DashboardPage />);
    const charts = section(CHARTS_HEADING);
    expect(within(charts).getAllByRole('figure')).toHaveLength(3);
    expect(within(charts).getAllByRole('table', { hidden: true })).toHaveLength(3);
  });

  it('shows the tariff and the billing period', () => {
    renderWithProviders(<DashboardPage />);
    const info = section('Tariff and billing period');
    expect(info).toHaveTextContent('Tariff: Rp1.500 per kWh. Billing period: 30 days.');
  });

  it('shows the demo label, the example-tariff notice with a Settings link and the disclaimer', () => {
    renderWithProviders(<DashboardPage />);
    expect(screen.getByText(DEMO_DATA_LABEL_TEXT)).toBeVisible();
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to Settings' })).toHaveAttribute(
      'href',
      '#/settings'
    );
    expect(screen.queryByRole('button', { name: 'Confirm tariff' })).toBeNull();
    const disclaimer = screen.getByRole('region', { name: 'Disclaimer' });
    for (const statement of [
      DISCLAIMER_ESTIMATE_STATEMENT,
      DISCLAIMER_POWER_STATEMENT,
      DISCLAIMER_SAVINGS_STATEMENT,
    ]) {
      expect(disclaimer).toHaveTextContent(statement);
    }
  });

  it('links to the Simulator and has no Add appliance control while appliances exist', () => {
    renderWithProviders(<DashboardPage />);
    expect(screen.getByRole('link', { name: QUICK_SIMULATION_LABEL })).toHaveAttribute(
      'href',
      '#/simulator'
    );
    expect(screen.queryByRole('link', { name: ADD_APPLIANCE_LABEL })).toBeNull();
    expect(screen.queryByRole('button', { name: ADD_APPLIANCE_LABEL })).toBeNull();
  });

  it('has one h1 and h2 sections, and sets the document title', () => {
    renderWithProviders(<DashboardPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dashboard');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      SUMMARY_HEADING,
      'Tariff and billing period',
      RANKING_HEADING,
      CATEGORY_HEADING,
      CHARTS_HEADING,
    ]);
    expect(document.title).toBe('Dashboard — PlugWise');
  });
});

describe('Dashboard flags', () => {
  it('hides the demo label and the example notice when the flags are false', () => {
    renderWithProviders(<DashboardPage />, {
      data: dataWith(DEMO_DATA.appliances.slice(), {
        isDemoData: false,
        settings: { ...DEMO_DATA.settings, isExampleTariff: false },
      }),
    });
    expect(screen.queryByText(DEMO_DATA_LABEL_TEXT)).toBeNull();
    expect(screen.queryByText(EXAMPLE_TARIFF_TEXT)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Go to Settings' })).toBeNull();
  });
});

describe('empty Dashboard', () => {
  it('shows zero totals, empty states, the Add appliance button and no chart figures', () => {
    const { container } = renderWithProviders(<DashboardPage />, { data: dataWith([]) });
    const cards = section(SUMMARY_HEADING);
    expect(within(cards).getByText('0,00 kWh')).toBeVisible();
    expect(within(cards).getByText('Rp0')).toBeVisible();
    expect(within(cards).getByText('0')).toBeVisible();
    expect(within(cards).getByText(NO_APPLIANCES_MESSAGE)).toBeVisible();
    expect(within(section(RANKING_HEADING)).getByText(NO_APPLIANCES_MESSAGE)).toBeVisible();
    expect(within(section(CATEGORY_HEADING)).getByText(NO_APPLIANCES_MESSAGE)).toBeVisible();
    expect(within(section(CHARTS_HEADING)).getAllByText(NO_APPLIANCES_MESSAGE)).toHaveLength(3);
    expect(screen.queryByRole('figure')).toBeNull();
    expect(container.querySelector('svg.recharts-surface')).toBeNull();
    expect(screen.getByRole('button', { name: ADD_APPLIANCE_LABEL })).toBeEnabled();
    expect(screen.queryByRole('link', { name: ADD_APPLIANCE_LABEL })).toBeNull();
    expect(screen.getByRole('link', { name: QUICK_SIMULATION_LABEL })).toHaveAttribute(
      'href',
      '#/simulator'
    );
    expect(screen.getByRole('region', { name: 'Disclaimer' })).toBeVisible();
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });
});

describe('invalid and out-of-range values', () => {
  it('shows a message instead of the summary when stored values are invalid', () => {
    const invalid = appliance('x', 'Bad', -1);
    const { container } = renderWithProviders(<DashboardPage />, { data: dataWith([invalid]) });
    expect(screen.getByText(SUMMARY_UNAVAILABLE_MESSAGE)).toBeVisible();
    expect(screen.queryByRole('region', { name: RANKING_HEADING })).toBeNull();
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });

  it('shows the out-of-range text and the limit message, never a number', () => {
    const big = Array.from({ length: 25 }, (_, index) =>
      appliance(`big-${index}`, `Big ${index}`, 50_000, {
        hoursPerDay: 24,
        daysPerPeriod: 366,
        quantity: 100,
      })
    );
    const data = dataWith(big, {
      settings: { ...DEMO_DATA.settings, billingPeriodDays: 366 },
    });
    const { container } = renderWithProviders(<DashboardPage />, { data });
    const cards = section(SUMMARY_HEADING);
    expect(within(cards).getAllByText(OUT_OF_RANGE_TEXT).length).toBeGreaterThan(0);
    expect(within(cards).getByText(/Estimated energy exceeds the calculation limit/)).toBeVisible();
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });
});

describe('updates', () => {
  it('recalculates when an appliance is added through the service', () => {
    let add: ReturnType<typeof useApplianceService>['addAppliance'] | null = null;
    function Probe() {
      add = useApplianceService().addAppliance;
      return null;
    }
    renderWithProviders(
      <>
        <DashboardPage />
        <Probe />
      </>
    );
    expect(within(section(SUMMARY_HEADING)).getByText('138,60 kWh')).toBeVisible();
    act(() => {
      add?.({
        name: 'Heater',
        category: 'Other',
        powerWatts: '1000',
        hoursPerDay: '1',
        daysPerPeriod: '30',
        quantity: '1',
        description: '',
      });
    });
    const expected = summaryOf(
      dataWith([...DEMO_DATA.appliances, appliance('new', 'Heater', 1000)])
    );
    expect(expected.applianceCount).toBe(4);
    const cards = section(SUMMARY_HEADING);
    expect(within(cards).getByText(text(formatEnergy(expected.totalEnergyKwh)))).toBeVisible();
    expect(within(cards).getByText(text(formatCost(expected.totalEstimatedCost)))).toBeVisible();
    expect(within(cards).getByText('4')).toBeVisible();
    expect(rowsOf(within(section(RANKING_HEADING)).getByRole('table'))).toHaveLength(5);
    expect(within(section(CHARTS_HEADING)).getAllByRole('figure')).toHaveLength(3);
  });
});

describe('Add appliance from the empty Dashboard', () => {
  const user = () => userEvent.setup();

  async function fillValidForm(u: ReturnType<typeof userEvent.setup>): Promise<void> {
    await u.type(screen.getByLabelText(/^Name/), 'Fan');
    await u.selectOptions(screen.getByLabelText(/^Category/), 'Cooling');
    await u.type(screen.getByLabelText(/^Power/), '1000');
    await u.type(screen.getByLabelText(/^Hours per day/), '1');
  }

  function renderEmpty() {
    const captured: { appliances: readonly Appliance[] } = { appliances: [] };
    function Probe() {
      captured.appliances = useAppliances();
      return null;
    }
    const result = renderWithProviders(
      <>
        <DashboardPage />
        <Probe />
      </>,
      { data: dataWith([], { isDemoData: false }) }
    );
    return { ...result, captured };
  }

  it('opens the Appliance form dialog from the button', async () => {
    const u = user();
    renderEmpty();
    expect(screen.queryByRole('dialog')).toBeNull();
    await u.click(screen.getByRole('button', { name: ADD_APPLIANCE_LABEL }));
    const dialog = screen.getByRole('dialog', { name: 'Add appliance' });
    expect(within(dialog).getByLabelText(/^Days per billing period/)).toHaveValue('30');
    expect(document.activeElement).toBe(within(dialog).getByLabelText(/^Name/));
  });

  it('adds an appliance, closes the dialog, updates the Dashboard and announces it', async () => {
    const u = user();
    const { captured } = renderEmpty();
    await u.click(screen.getByRole('button', { name: ADD_APPLIANCE_LABEL }));
    await fillValidForm(u);
    await u.click(screen.getByRole('button', { name: 'Save appliance' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(captured.appliances).toHaveLength(1);
    expect(captured.appliances[0]).toMatchObject({ name: 'Fan', powerWatts: 1000 });
    const expected = summaryOf(dataWith([appliance('new', 'Fan', 1000, { category: 'Cooling' })]));
    const cards = section(SUMMARY_HEADING);
    expect(
      within(cards).getAllByText(text(formatEnergy(expected.totalEnergyKwh))).length
    ).toBeGreaterThan(0);
    expect(
      within(cards).getAllByText(text(formatCost(expected.totalEstimatedCost))).length
    ).toBeGreaterThan(0);
    expect(within(cards).getByText('1')).toBeVisible();
    expect(within(cards).queryByText(NO_APPLIANCES_MESSAGE)).toBeNull();
    const ranking = rowsOf(within(section(RANKING_HEADING)).getByRole('table'));
    expect(ranking[1]?.[1]).toBe('Fan');
    const categories = rowsOf(within(section(CATEGORY_HEADING)).getByRole('table'));
    expect(categories[1]?.[0]).toBe('Cooling');
    const charts = section(CHARTS_HEADING);
    expect(within(charts).getAllByRole('figure')).toHaveLength(3);
    const chartTables = within(charts).getAllByRole('table', { hidden: true });
    expect(chartTables).toHaveLength(3);
    for (const table of chartTables) expect(table).toHaveTextContent(/Fan|Cooling/);
    expect(await screen.findByText(APPLIANCE_ADDED_MESSAGE)).toBeInTheDocument();
    // The trigger is gone; focus falls back to the page heading, never body.
    expect(screen.queryByRole('button', { name: ADD_APPLIANCE_LABEL })).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    });
  });

  it('keeps the dialog open with errors and adds nothing on an invalid submit', async () => {
    const u = user();
    const { captured } = renderEmpty();
    await u.click(screen.getByRole('button', { name: ADD_APPLIANCE_LABEL }));
    await u.type(screen.getByLabelText(/^Name/), 'Fan');
    await u.click(screen.getByRole('button', { name: 'Save appliance' }));
    const dialog = screen.getByRole('dialog');
    expect(captured.appliances).toHaveLength(0);
    expect(within(dialog).getByLabelText(/^Power/)).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('Fan');
    expect(await screen.findByText(/fields need attention/)).toBeInTheDocument();
  });

  it('closes on Cancel and on Escape without saving and returns focus to the button', async () => {
    const u = user();
    const { captured } = renderEmpty();
    const trigger = screen.getByRole('button', { name: ADD_APPLIANCE_LABEL });
    await u.click(trigger);
    await u.type(screen.getByLabelText(/^Name/), 'Fan');
    await u.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    await u.click(trigger);
    await u.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    expect(captured.appliances).toHaveLength(0);
    expect(screen.getAllByText(NO_APPLIANCES_MESSAGE).length).toBeGreaterThan(0);
  });

  it('adds only one appliance on a double submit', async () => {
    const u = user();
    const { captured } = renderEmpty();
    await u.click(screen.getByRole('button', { name: ADD_APPLIANCE_LABEL }));
    await fillValidForm(u);
    const form = screen.getByRole('dialog').querySelector('form');
    if (form === null) throw new Error('form not found');
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(captured.appliances).toHaveLength(1);
  });
});
