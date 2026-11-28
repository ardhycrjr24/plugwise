/**
 * Task 25.2: application-level effects of the Settings page, through the real app root (`renderApp`:
 * same `prepareApp`, `App` and StrictMode as `main.tsx`; storage, clock, ids and controller timers
 * are injected). Covers a tariff change (7.4), the example-tariff flag (7.6–7.13), the billing
 * period block (8.5), a tariff of 0 (8.7) and the 20.6 storage notice across pages.
 *
 * The form itself (field errors, kept values, the one-option currency list, the storage notice text,
 * the unsaved-change registration) is asserted in `settings-page.test.tsx` and is not repeated here.
 * Expected Dashboard values are derived from the domain summary and the Formatter, not from
 * hand-written strings alone.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  buildBaselineSummary,
  checkBillingPeriodReduction,
  compareScenarios,
} from '@/domain/calculations';
import { buildChartData } from '@/domain/calculations/chart-data';
import {
  NOT_APPLICABLE_TEXT,
  formatCost,
  formatEnergy,
  formatShare,
} from '@/domain/formatting/format';
import type { GuardedPercentage } from '@/domain/models/calculation';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { ElectricitySettings } from '@/domain/models/settings';
import type { Scenario } from '@/domain/models/scenario';
import { COST_DISTRIBUTION_TITLE } from '@/components/dashboard/cost-distribution-chart';
import { EXAMPLE_TARIFF_TEXT } from '@/components/shared/example-tariff-notice';
import {
  CATEGORY_HEADING,
  CHARTS_HEADING,
  RANKING_HEADING,
  SETTINGS_IN_USE_HEADING,
  SUMMARY_HEADING,
} from '@/pages/dashboard-messages';
import { compareScenarioName } from '@/pages/scenarios-messages';
import {
  STORAGE_NOTICE_TEXT,
  TARIFF_CONFIRMED_MESSAGE,
  SETTINGS_SAVED_MESSAGE,
  billingPeriodTooShortMessage,
} from '@/pages/settings-messages';
import { COST_CARD_TITLE, ENERGY_CARD_TITLE } from '@/pages/simulator-messages';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  PAGES,
  announcementCount,
  announcements,
  createManualTimers,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { createSpyStorage, type SpyStorage } from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

type User = ReturnType<typeof userEvent.setup>;
type Text = { kind: string; text?: string };

const text = (value: Text): string => value.text ?? '';
/** A minus sign, hyphen or en dash directly before "Rp" or a digit: a negative-looking value. */
const NEGATIVE_LOOKING = /[-\u2212\u2013]\s*(Rp|\d)/;
/** A negative cost. Energy differences such as "-60,00 kWh" are legitimate on the Scenario pages. */
const NEGATIVE_COST = /[-\u2212\u2013]\s*Rp/;
const BROKEN_VALUE = /NaN|Infinity|undefined|\bnull\b/;

/** AC at 4 h instead of 8 h: 78,60 kWh simulated against 138,60 kWh. */
const LESS_AC: Scenario = {
  id: 'scenario-less-ac',
  name: 'Less AC',
  description: '',
  applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
  createdAt: '2025-02-01T00:00:00.000Z',
};
const DEMO_WITH_SCENARIO: PersistedData = {
  ...DEMO_DATA,
  scenarios: [LESS_AC],
  isDemoData: false,
};

function withTariff(data: PersistedData, tariffPerKwh: number): PersistedData {
  return { ...data, settings: { ...data.settings, tariffPerKwh } };
}

function startApp(options: { data?: PersistedData; hash?: string; storage?: SpyStorage } = {}) {
  const storage =
    options.storage ??
    (options.data === undefined
      ? createSpyStorage()
      : createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(options.data) }));
  const manual = createManualTimers();
  const view = renderApp({ storage, timers: manual.timers, hash: options.hash ?? '#/dashboard' });
  return { ...view, storage, manual };
}

function storedSettings(storage: SpyStorage): ElectricitySettings {
  const raw = storage.peek(SNAPSHOT_STORAGE_KEY);
  if (raw === null) throw new Error('Nothing is stored');
  return (JSON.parse(raw) as { settings: ElectricitySettings }).settings;
}

function storedRaw(storage: SpyStorage): { appliances: { daysPerPeriod: number }[] } {
  const raw = storage.peek(SNAPSHOT_STORAGE_KEY);
  if (raw === null) throw new Error('Nothing is stored');
  return JSON.parse(raw) as { appliances: { daysPerPeriod: number }[] };
}

// ---------- Settings page helpers ----------

const tariffField = (): HTMLElement => screen.getByLabelText(/^Tariff/);
const billingField = (): HTMLElement => screen.getByLabelText(/^Billing period/);
const saveButton = (): HTMLElement => screen.getByRole('button', { name: 'Save settings' });
const confirmButton = (): HTMLElement => screen.getByRole('button', { name: 'Confirm tariff' });
const queryConfirmButton = (): HTMLElement | null =>
  screen.queryByRole('button', { name: 'Confirm tariff' });

async function replaceText(user: User, field: HTMLElement, value: string): Promise<void> {
  await user.clear(field);
  await user.type(field, value);
}

async function saveSettings(
  user: User,
  values: { tariff?: string; billing?: string }
): Promise<void> {
  if (values.tariff !== undefined) await replaceText(user, tariffField(), values.tariff);
  if (values.billing !== undefined) await replaceText(user, billingField(), values.billing);
  await user.click(saveButton());
}

/** The error text attached to a field through `aria-describedby`. */
function errorMessageOf(field: HTMLElement): string {
  const ids = (field.getAttribute('aria-describedby') ?? '').split(' ');
  return (
    ids
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .find((content) => content.startsWith('Error:')) ?? ''
  );
}

/** The status line next to the tariff field ("Example tariff" or "Your tariff"). */
function tariffStatus(): HTMLElement {
  const firstId = (tariffField().getAttribute('aria-describedby') ?? '').split(' ')[0] ?? '';
  const element = document.getElementById(firstId);
  if (element === null) throw new Error('No tariff status');
  return element;
}

// ---------- Dashboard helpers ----------

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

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

interface DashboardView {
  energy: string;
  cost: string;
  highest: string;
  ranking: string[][];
  categories: string[][];
  costChart: string[][];
  settingsLine: string;
}

function readDashboard(): DashboardView {
  const highestHeading = within(section(SUMMARY_HEADING)).getByRole('heading', {
    level: 3,
    name: 'Highest estimated consumer',
  });
  const costTable = within(section(CHARTS_HEADING)).getByRole('table', {
    name: `Data table: ${COST_DISTRIBUTION_TITLE}`,
    hidden: true,
  });
  return {
    energy: cardValue('Total estimated energy (kWh)'),
    cost: cardValue('Total estimated cost'),
    highest: highestHeading.parentElement?.textContent ?? '',
    ranking: rowsOf(within(section(RANKING_HEADING)).getByRole('table')).slice(1),
    categories: rowsOf(within(section(CATEGORY_HEADING)).getByRole('table')).slice(1),
    costChart: rowsOf(costTable).slice(1),
    settingsLine: within(section(SETTINGS_IN_USE_HEADING)).getByText(/^Tariff:/).textContent ?? '',
  };
}

const shareText = (share: GuardedPercentage): string =>
  share === null ? NOT_APPLICABLE_TEXT : text(formatShare(share));

/** What the Dashboard must show for `data`, from the domain summary and the Formatter. */
function expectedDashboard(data: PersistedData): DashboardView {
  const outcome = buildBaselineSummary(data.appliances, data.settings);
  if (!outcome.ok) throw new Error('expected a valid summary');
  const summary = outcome.value;
  const days = data.settings.billingPeriodDays;
  const top = summary.highestConsumer;
  if (top === null) throw new Error('expected a highest consumer');
  return {
    energy: text(formatEnergy(summary.totalEnergyKwh)),
    cost: text(formatCost(summary.totalEstimatedCost)),
    highest: `Highest estimated consumer${top.name}${text(formatEnergy(top.energyKwh))} · ${text(formatCost(top.estimatedCost))}`,
    ranking: summary.ranking.map((row) => [
      String(row.rank),
      row.name,
      text(formatEnergy(row.energyKwh)),
      text(formatCost(row.estimatedCost)),
    ]),
    categories: summary.categories.map((row) => [
      row.category,
      text(formatEnergy(row.energyKwh)),
      shareText(row.sharePercent),
    ]),
    costChart: buildChartData(summary).costByAppliance.rows.map((row) => [
      row.label,
      text(formatCost(row.value)),
      shareText(row.sharePercent),
    ]),
    settingsLine: `Tariff: ${text(formatCost(data.settings.tariffPerKwh))} per kWh. Billing period: ${days} ${days === 1 ? 'day' : 'days'}.`,
  };
}

/** The Scenario card's value for a term (the definition next to it). */
function scenarioCardValue(name: string, term: string): string {
  const article = screen.getByRole('article', { name });
  const definition = within(article).getByText(term).nextElementSibling;
  if (definition === null) throw new Error(`no value for "${term}"`);
  return definition.textContent ?? '';
}

function comparisonOf(data: PersistedData, scenario: Scenario) {
  const outcome = compareScenarios(data.appliances, data.scenarios, data.settings);
  if (!outcome.ok) throw new Error('expected a valid comparison');
  const result = outcome.value.byScenarioId[scenario.id];
  if (result === undefined) throw new Error('expected a result for the scenario');
  return result;
}

function mainText(): string {
  return screen.getByRole('main').textContent ?? '';
}

describe('a tariff change (7.4)', () => {
  it('recalculates cost and keeps energy, on Dashboard and Scenarios, and persists it', async () => {
    const user = userEvent.setup();
    const { storage, manual } = startApp({ data: DEMO_WITH_SCENARIO });
    const before = readDashboard();
    expect(before).toEqual(expectedDashboard(DEMO_WITH_SCENARIO));
    expect(before.energy).toBe('138,60 kWh');
    expect(before.cost).toBe('Rp207.900');
    const baselineScenario = comparisonOf(DEMO_WITH_SCENARIO, LESS_AC);

    await goTo('#/settings', 'Settings');
    await saveSettings(user, { tariff: '2000' });
    await goTo('#/dashboard', 'Dashboard');

    const changed = withTariff(DEMO_WITH_SCENARIO, 2000);
    const after = readDashboard();
    expect(after).toEqual(expectedDashboard(changed));
    // 138,60 kWh × Rp2.000, derived by the domain and checked by hand.
    expect(after.cost).toBe('Rp277.200');
    expect(after.cost).not.toBe(before.cost);
    expect(after.energy).toBe(before.energy);
    expect(after.settingsLine).toBe('Tariff: Rp2.000 per kWh. Billing period: 30 days.');
    expect(after.ranking.map((row) => row[3])).toEqual(['Rp240.000', 'Rp31.200', 'Rp6.000']);
    expect(after.ranking.map((row) => row[3])).not.toEqual(before.ranking.map((row) => row[3]));
    expect(after.ranking.map((row) => row[2])).toEqual(before.ranking.map((row) => row[2]));
    // Every cost follows the energy by the same factor, so the shares (cost and energy) stay equal.
    expect(after.costChart.map((row) => row[2])).toEqual(before.costChart.map((row) => row[2]));
    expect(after.categories).toEqual(before.categories);

    await goTo('#/scenarios', 'Scenarios');
    const result = comparisonOf(changed, LESS_AC);
    expect(text(formatCost(result.simulatedEstimatedCost))).toBe('Rp157.200');
    expect(scenarioCardValue('Less AC', COST_CARD_TITLE)).toBe(
      text(formatCost(result.simulatedEstimatedCost))
    );
    expect(scenarioCardValue('Less AC', COST_CARD_TITLE)).not.toBe(
      text(formatCost(baselineScenario.simulatedEstimatedCost))
    );
    expect(scenarioCardValue('Less AC', ENERGY_CARD_TITLE)).toBe(
      text(formatEnergy(baselineScenario.simulatedEnergyKwh))
    );
    expect(scenarioCardValue('Less AC', 'Change in estimated cost')).toContain(
      text(formatCost(result.costSaved))
    );

    manual.runAll();
    expect(storedSettings(storage)).toEqual({
      tariffPerKwh: 2000,
      currency: 'IDR',
      billingPeriodDays: 30,
      isExampleTariff: false,
    });
  });

  it('does not use a typed but unsaved tariff anywhere, and writes nothing', async () => {
    const user = userEvent.setup();
    const { storage, manual } = startApp();
    const before = readDashboard();

    await goTo('#/settings', 'Settings');
    await replaceText(user, tariffField(), '2500');
    // The status line shows the stored tariff while the field holds the draft.
    expect(tariffStatus()).toHaveTextContent('Rp1.500 per kWh');
    expect(tariffField()).toHaveValue('2500');
    await goTo('#/dashboard', 'Dashboard');

    expect(readDashboard()).toEqual(before);
    expect(readDashboard()).toEqual(expectedDashboard(DEMO_DATA));
    manual.runAll();
    // Only the initial Demo_Data snapshot is written; the draft never reaches storage.
    expect(storedSettings(storage)).toEqual(DEMO_DATA.settings);
    // The unsaved draft is gone after leaving the page: Settings shows the stored value again.
    await goTo('#/settings', 'Settings');
    expect(tariffField()).toHaveValue('1500');
    expect(screen.getByText('Example tariff')).toBeVisible();
  });
});

describe('the example tariff flag (7.6–7.13)', () => {
  it('starts as an example on Settings and Dashboard', async () => {
    startApp();
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toBeVisible();
    await goTo('#/settings', 'Settings');
    expect(tariffStatus()).toHaveTextContent('Example tariff');
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toBeVisible();
    expect(confirmButton()).toBeVisible();
  });

  it('turns the flag off when a numerically different tariff is saved, and keeps it off after a reload', async () => {
    const user = userEvent.setup();
    const { storage, manual, unmount } = startApp({ hash: '#/settings' });
    await saveSettings(user, { tariff: '1800' });
    await settleAnnouncements();

    expect(tariffStatus()).toHaveTextContent('Your tariff');
    expect(queryConfirmButton()).toBeNull();
    expect(screen.queryByText(EXAMPLE_TARIFF_TEXT)).toBeNull();
    expect(announcementCount('live-polite', SETTINGS_SAVED_MESSAGE)).toBe(1);
    await goTo('#/dashboard', 'Dashboard');
    expect(screen.queryByText(EXAMPLE_TARIFF_TEXT)).toBeNull();

    manual.runAll();
    expect(storedSettings(storage).isExampleTariff).toBe(false);
    unmount();

    startApp({ storage, hash: '#/dashboard' });
    expect(screen.queryByText(EXAMPLE_TARIFF_TEXT)).toBeNull();
    await goTo('#/settings', 'Settings');
    expect(tariffStatus()).toHaveTextContent('Your tariff');
    expect(tariffStatus()).toHaveTextContent('Rp1.800 per kWh');
    expect(queryConfirmButton()).toBeNull();
  });

  it('keeps the flag when only the billing period changes, and after a reload', async () => {
    const user = userEvent.setup();
    const { storage, manual, unmount } = startApp({ hash: '#/settings' });
    // Same number, different text: design §6.4 compares parsed numbers.
    await saveSettings(user, { tariff: '1500', billing: '31' });

    expect(tariffStatus()).toHaveTextContent('Example tariff');
    expect(tariffStatus()).toHaveTextContent('31 days');
    expect(confirmButton()).toBeVisible();
    await goTo('#/dashboard', 'Dashboard');
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toBeVisible();

    manual.runAll();
    expect(storedSettings(storage)).toEqual({
      tariffPerKwh: 1500,
      currency: 'IDR',
      billingPeriodDays: 31,
      isExampleTariff: true,
    });
    unmount();
    startApp({ storage, hash: '#/settings' });
    expect(tariffStatus()).toHaveTextContent('Example tariff');
    expect(confirmButton()).toBeVisible();
  });

  it('confirms the tariff: only the flag changes, a typed draft stays, one polite announcement, survives a reload', async () => {
    const user = userEvent.setup();
    const { storage, manual, unmount } = startApp({ hash: '#/settings' });
    await replaceText(user, tariffField(), '1750');
    await user.click(confirmButton());
    await settleAnnouncements();

    expect(tariffField()).toHaveValue('1750');
    expect(tariffStatus()).toHaveTextContent('Your tariff');
    expect(tariffStatus()).toHaveTextContent('Rp1.500 per kWh');
    expect(queryConfirmButton()).toBeNull();
    expect(screen.queryByText(EXAMPLE_TARIFF_TEXT)).toBeNull();
    expect(announcementCount('live-polite', TARIFF_CONFIRMED_MESSAGE)).toBe(1);
    expect(announcements('live-polite')).not.toContain(SETTINGS_SAVED_MESSAGE);

    await goTo('#/dashboard', 'Dashboard');
    expect(screen.queryByText(EXAMPLE_TARIFF_TEXT)).toBeNull();
    expect(readDashboard()).toEqual({
      ...expectedDashboard(DEMO_DATA),
    });

    manual.runAll();
    expect(storedSettings(storage)).toEqual({
      ...DEMO_DATA.settings,
      isExampleTariff: false,
    });
    unmount();
    startApp({ storage, hash: '#/settings' });
    expect(tariffStatus()).toHaveTextContent('Your tariff');
    expect(queryConfirmButton()).toBeNull();
  });

  it('sets the flag again when the Demo_Data is reset (26.4)', async () => {
    const user = userEvent.setup();
    startApp({ hash: '#/settings' });
    await user.click(confirmButton());
    expect(queryConfirmButton()).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));

    expect(tariffStatus()).toHaveTextContent('Example tariff');
    expect(confirmButton()).toBeVisible();
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toBeVisible();
  });

  it('saves a draft equal to an earlier save once a reset has changed the stored values', async () => {
    const user = userEvent.setup();
    const { storage, manual } = startApp({ hash: '#/settings' });
    await saveSettings(user, { tariff: '2000' });
    await user.click(screen.getByRole('button', { name: 'Reset demo data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset to Demo Data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reset to demo data' }));
    expect(tariffField()).toHaveValue('1500');

    await saveSettings(user, { tariff: '2000' });

    expect(tariffStatus()).toHaveTextContent('Rp2.000 per kWh');
    manual.runAll();
    expect(storedSettings(storage).tariffPerKwh).toBe(2000);
  });
});

describe('a billing period shorter than the days in use (8.5)', () => {
  const SUMMER_PLAN: Scenario = {
    id: 'scenario-summer',
    name: 'Summer plan',
    description: '',
    applianceOverrides: { 'demo-laptop': { daysPerPeriod: 28 } },
    createdAt: '2025-02-01T00:00:00.000Z',
  };
  const WITH_SUMMER_PLAN: PersistedData = {
    ...DEMO_DATA,
    scenarios: [SUMMER_PLAN],
    isDemoData: false,
  };

  it('names the Appliances and Scenarios, changes nothing in memory or storage, and saves once corrected', async () => {
    const user = userEvent.setup();
    const { storage, manual } = startApp({ data: WITH_SUMMER_PLAN, hash: '#/settings' });
    storage.clearCalls();

    await saveSettings(user, { billing: '20' });
    await settleAnnouncements();

    const conflict = checkBillingPeriodReduction(WITH_SUMMER_PLAN, 20);
    if (conflict === null) throw new Error('expected a conflict');
    const message = errorMessageOf(billingField());
    expect(message).toContain(billingPeriodTooShortMessage(conflict));
    expect(message).toContain(
      'Affected appliances: AC (30 days), Laptop (30 days), LED lamp (30 days).'
    );
    expect(message).toContain('Affected scenarios: Summer plan.');
    expect(billingField()).toHaveAttribute('aria-invalid', 'true');
    expect(billingField()).toHaveValue('20');
    expect(billingField()).toHaveFocus();
    expect(
      announcements('live-assertive').some(
        (entry) => entry.includes('Affected appliances') && entry.includes('Summer plan')
      )
    ).toBe(true);
    expect(announcements('live-polite')).not.toContain(SETTINGS_SAVED_MESSAGE);
    // Nothing changed in memory (the status shows the stored value) or in storage.
    expect(tariffStatus()).toHaveTextContent('30 days');
    manual.runAll();
    expect(storage.callsOf('setItem')).toEqual([]);
    await goTo('#/dashboard', 'Dashboard');
    expect(screen.getByText(/Billing period: 30 days\./)).toBeVisible();

    await goTo('#/settings', 'Settings');
    await saveSettings(user, { billing: '31' });
    expect(billingField()).not.toHaveAttribute('aria-invalid');
    await goTo('#/dashboard', 'Dashboard');
    // Appliances and Overrides are untouched (7.10), so energy and cost stay the same.
    expect(screen.getByText(/Billing period: 31 days\./)).toBeVisible();
    expect(screen.getByText('Estimated for 31 days (billing period)')).toBeVisible();
    expect(cardValue('Total estimated energy (kWh)')).toBe('138,60 kWh');
    manual.runAll();
    const stored = storedRaw(storage);
    expect(storedSettings(storage).billingPeriodDays).toBe(31);
    expect(stored.appliances.map((appliance) => appliance.daysPerPeriod)).toEqual([30, 30, 30]);
  });

  it('names only Scenarios when only a saved Override is too long', async () => {
    const user = userEvent.setup();
    const data: PersistedData = {
      ...WITH_SUMMER_PLAN,
      appliances: DEMO_DATA.appliances.map((appliance) => ({ ...appliance, daysPerPeriod: 10 })),
    };
    const { storage, manual } = startApp({ data, hash: '#/settings' });
    storage.clearCalls();

    await saveSettings(user, { billing: '15' });

    const message = errorMessageOf(billingField());
    expect(message).toContain('Affected scenarios: Summer plan.');
    expect(message).not.toContain('Affected appliances');
    expect(billingField()).toHaveFocus();
    manual.runAll();
    expect(storage.callsOf('setItem')).toEqual([]);
  });

  it('names only Appliances when only their days are too long', async () => {
    const user = userEvent.setup();
    const data: PersistedData = {
      ...WITH_SUMMER_PLAN,
      scenarios: [{ ...SUMMER_PLAN, applianceOverrides: { 'demo-laptop': { daysPerPeriod: 5 } } }],
    };
    const { storage, manual } = startApp({ data, hash: '#/settings' });
    storage.clearCalls();

    await saveSettings(user, { billing: '20' });

    const message = errorMessageOf(billingField());
    expect(message).toContain(
      'Affected appliances: AC (30 days), Laptop (30 days), LED lamp (30 days).'
    );
    expect(message).not.toContain('Affected scenarios');
    manual.runAll();
    expect(storage.callsOf('setItem')).toEqual([]);
  });

  it('checks saved Scenarios only: a Working_Scenario Override is gone before Settings opens', async () => {
    const user = userEvent.setup();
    const data: PersistedData = {
      ...DEMO_DATA,
      appliances: DEMO_DATA.appliances.map((appliance) => ({ ...appliance, daysPerPeriod: 10 })),
      isDemoData: false,
    };
    const { storage, manual } = startApp({ data, hash: '#/simulator' });

    const days = screen.getByLabelText('Days per period: AC');
    await replaceText(user, days, '28');
    expect(days).toHaveValue('28');

    // Leaving the Simulator discards the Working_Scenario (27.5); a period of 15 is then allowed.
    await goTo('#/settings', 'Settings');
    await saveSettings(user, { billing: '15' });
    expect(billingField()).not.toHaveAttribute('aria-invalid');
    expect(tariffStatus()).toHaveTextContent('15 days');
    manual.runAll();
    expect(storedSettings(storage).billingPeriodDays).toBe(15);

    await goTo('#/simulator', 'Simulator');
    expect(screen.getByLabelText('Days per period: AC')).toHaveValue('10');
  });
});

describe('a tariff of 0 (8.7)', () => {
  const ZERO = withTariff(DEMO_WITH_SCENARIO, 0);

  it('shows Rp0 without a minus sign, keeps energy and shows N/A for cost shares', async () => {
    const user = userEvent.setup();
    const { storage, manual } = startApp({ data: DEMO_WITH_SCENARIO, hash: '#/settings' });
    await saveSettings(user, { tariff: '0' });
    expect(tariffStatus()).toHaveTextContent('Rp0 per kWh');
    expect(mainText()).not.toMatch(NEGATIVE_LOOKING);
    await goTo('#/dashboard', 'Dashboard');

    const view = readDashboard();
    expect(view).toEqual(expectedDashboard(ZERO));
    expect(view.cost).toBe('Rp0');
    expect(view.energy).toBe('138,60 kWh');
    expect(view.settingsLine).toBe('Tariff: Rp0 per kWh. Billing period: 30 days.');
    expect(view.highest).toContain('AC');
    expect(view.highest).toContain('120,00 kWh · Rp0');
    expect(view.ranking).toEqual([
      ['1', 'AC', '120,00 kWh', 'Rp0'],
      ['2', 'Laptop', '15,60 kWh', 'Rp0'],
      ['3', 'LED lamp', '3,00 kWh', 'Rp0'],
    ]);
    expect(view.costChart).toEqual([
      ['1. AC', 'Rp0', NOT_APPLICABLE_TEXT],
      ['2. Laptop', 'Rp0', NOT_APPLICABLE_TEXT],
      ['3. LED lamp', 'Rp0', NOT_APPLICABLE_TEXT],
    ]);
    expect(mainText()).not.toMatch(NEGATIVE_LOOKING);
    expect(mainText()).not.toMatch(BROKEN_VALUE);
    expect(mainText()).not.toContain('-Rp0');

    manual.runAll();
    expect(storedSettings(storage).tariffPerKwh).toBe(0);
  });

  it('shows zero costs in the Scenarios and Simulator without minus zero or false savings', async () => {
    const user = userEvent.setup();
    startApp({ data: ZERO, hash: '#/scenarios' });
    const result = comparisonOf(ZERO, LESS_AC);
    expect(Object.is(result.costSaved, 0)).toBe(true);
    expect(Object.is(result.costDifference, 0)).toBe(true);

    expect(scenarioCardValue('Less AC', COST_CARD_TITLE)).toBe('Rp0');
    const costChange = scenarioCardValue('Less AC', 'Change in estimated cost');
    expect(costChange).toContain('Rp0');
    expect(costChange).toContain('No visible change');
    expect(costChange).not.toContain('Estimated savings');
    expect(costChange).not.toContain('Estimated increase');
    // The energy saving is real and still labelled as an estimate.
    expect(scenarioCardValue('Less AC', 'Change in estimated energy')).toContain(
      'Estimated savings'
    );

    await user.click(screen.getByRole('checkbox', { name: compareScenarioName('Less AC') }));
    expect(mainText()).not.toMatch(NEGATIVE_COST);
    expect(mainText()).not.toMatch(BROKEN_VALUE);

    await goTo('#/simulator', 'Simulator');
    const costCard = screen.getByRole('region', { name: COST_CARD_TITLE });
    expect(costCard).toHaveTextContent('Rp0');
    expect(costCard).not.toHaveTextContent('Estimated savings');
    expect(costCard).not.toHaveTextContent('Estimated increase');
    expect(mainText()).not.toMatch(NEGATIVE_COST);
    expect(mainText()).not.toMatch(BROKEN_VALUE);
  });
});

describe('the storage notice (20.6)', () => {
  it('states local-only storage on Settings and no page claims a remote backup', async () => {
    startApp({ hash: '#/settings' });
    expect(screen.getByText(STORAGE_NOTICE_TEXT)).toBeVisible();
    for (const [hash, heading] of PAGES) {
      await goTo(hash, heading);
      const scanned = mainText().replace(STORAGE_NOTICE_TEXT, '');
      expect(scanned).not.toMatch(/\b(cloud|synced?|synchroni[sz]ed|remote backup|backed up)\b/i);
    }
  });
});
