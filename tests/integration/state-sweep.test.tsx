/**
 * Task 29.1: sweep of the empty, limit and out-of-range states across the five pages. Each test
 * here proves one gap the sweep found and fixed (39.3: the limit message sits in the same table,
 * card or panel as the "Too large to estimate accurately" text) or runs the compact text scan
 * (11.10–11.12: no NaN, Infinity, undefined, null or negative zero). The broad labelling and
 * text-rendering suite is Task 29.2 and is not duplicated here.
 */
import { describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { OUT_OF_RANGE_TEXT, formatLimitMessage } from '@/domain/formatting/format';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { AppliancesPage } from '@/pages/appliances-page';
import { DashboardPage } from '@/pages/dashboard-page';
import { ScenariosPage } from '@/pages/scenarios-page';
import { SettingsPage } from '@/pages/settings-page';
import { SimulatorPage } from '@/pages/simulator-page';
import { guardConsole } from '../support/console-guard';
import { renderWithProviders } from '../support/render-with-providers';

guardConsole();

const FORBIDDEN = /NaN|Infinity|undefined|null|-0(?![.,\d])|Rp-0(?![.,\d])/;

function maxAppliance(id: string, name: string): Appliance {
  return {
    id,
    name,
    category: 'Other',
    powerWatts: 50_000,
    hoursPerDay: 24,
    daysPerPeriod: 366,
    quantity: 100,
  };
}

const SCENARIO: Scenario = {
  id: 'scn-1',
  name: 'Fewer hours',
  description: '',
  applianceOverrides: { 'max-0': { hoursPerDay: 12 } },
  createdAt: '2025-01-01T00:00:00.000Z',
};

/** One Appliance of 43,92 million kWh at the highest tariff: its cost passes Max_Cost_Idr. */
const COST_LIMIT_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: [maxAppliance('max-0', 'Max 0')],
  settings: {
    tariffPerKwh: 100_000,
    currency: 'IDR',
    billingPeriodDays: 366,
    isExampleTariff: false,
  },
  scenarios: [SCENARIO],
  isDemoData: false,
};

/** 25 such Appliances at the demo tariff: the total energy passes Max_Energy_Kwh. */
const ENERGY_LIMIT_DATA: PersistedData = {
  ...DEMO_DATA,
  appliances: Array.from({ length: 25 }, (_, index) =>
    maxAppliance(`max-${index}`, `Max ${index}`)
  ),
  settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 366, isExampleTariff: false },
  scenarios: [{ ...SCENARIO, applianceOverrides: { 'max-0': { hoursPerDay: 12 } } }],
  isDemoData: false,
};

describe('Out_Of_Range display keeps its limit message in the same panel (39.3)', () => {
  it('Appliance list: a cost above the limit shows the text and the limit message inside the list', () => {
    renderWithProviders(<AppliancesPage />, { data: COST_LIMIT_DATA });
    const list = screen.getByRole('region', { name: 'Appliance list' });
    const panel = list.parentElement;
    if (panel === null) throw new Error('the list has no panel');
    expect(within(list).getAllByText(OUT_OF_RANGE_TEXT).length).toBeGreaterThan(0);
    expect(within(panel).getByText(formatLimitMessage('maxCostIdr'))).toBeVisible();
  });

  it('Simulator: Baseline totals shown while an input is invalid carry the limit message', () => {
    renderWithProviders(<SimulatorPage />, { data: ENERGY_LIMIT_DATA });
    fireEvent.change(screen.getByLabelText('Hours per day: Max 0'), { target: { value: 'abc' } });
    const energyCard = screen.getByRole('region', { name: 'Estimated energy (kWh)' });
    expect(within(energyCard).getByText(OUT_OF_RANGE_TEXT)).toBeVisible();
    expect(within(energyCard).getByText(formatLimitMessage('maxEnergyKwh'))).toBeVisible();
  });

  it('Scenario list: a card with a total above the limit shows the limit message inside the card', () => {
    renderWithProviders(<ScenariosPage />, { data: COST_LIMIT_DATA });
    const card = screen.getByRole('article', { name: SCENARIO.name });
    expect(within(card).getAllByText(OUT_OF_RANGE_TEXT).length).toBeGreaterThan(0);
    expect(within(card).getByText(formatLimitMessage('maxCostIdr'))).toBeVisible();
  });
});

const PAGES = [
  ['Dashboard', DashboardPage],
  ['Appliances', AppliancesPage],
  ['Simulator', SimulatorPage],
  ['Scenarios', ScenariosPage],
  ['Settings', SettingsPage],
] as const;

const ZERO_TARIFF_DATA: PersistedData = {
  ...DEMO_DATA,
  settings: { ...DEMO_DATA.settings, tariffPerKwh: 0, isExampleTariff: false },
  scenarios: [{ ...SCENARIO, applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } } }],
};

const STATES: readonly (readonly [string, PersistedData])[] = [
  [
    'no appliances and no scenarios',
    { ...DEMO_DATA, appliances: [], scenarios: [], isDemoData: false },
  ],
  ['cost above the limit', COST_LIMIT_DATA],
  ['energy above the limit', ENERGY_LIMIT_DATA],
  ['zero tariff (zero cost baseline)', ZERO_TARIFF_DATA],
];

describe('no NaN, Infinity, undefined, null or negative zero on any page (11.10–11.12)', () => {
  for (const [stateName, data] of STATES) {
    it(`${stateName}`, () => {
      for (const [pageName, Page] of PAGES) {
        const { container } = renderWithProviders(<Page />, { data });
        expect(container.textContent, `${pageName}, ${stateName}`).not.toMatch(FORBIDDEN);
        cleanup();
      }
    });
  }
});
