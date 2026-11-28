/**
 * Task 27.2: application-level Scenario and comparison suite. Everything runs through the real
 * application root (`renderApp`: same `prepareApp`, `App`, router, providers, StrictMode and
 * persistence controller as `main.tsx`) with injected storage, controller timers and hash
 * navigation; the console guard is on. Page-level proof of Task 27.1 is in `scenarios-page.test.tsx`
 * and the Simulator flows are in `simulator.test.tsx`; this file covers the cross-page flows.
 *
 * Expected values are derived in the test from the domain calculators and the Formatter
 * (`compareScenario`, `formatEnergy`, ...), with literal cross-checks where they are easy to work out.
 *
 * Seeded Scenarios carry creation dates in 2020 so that Scenarios created during a test (the app
 * services use the production clock) always sort first.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PERSISTENCE_WARNING_MESSAGE, SCENARIO_LIMIT_MESSAGE } from '@/app/hooks';
import { compareScenario } from '@/domain/calculations/comparison';
import {
  NOT_APPLICABLE_TEXT,
  formatCost,
  formatEnergy,
  formatPercentageChange,
  formatScenarioDate,
  type FormattedValue,
} from '@/domain/formatting/format';
import type { Appliance } from '@/domain/models/appliance';
import type { ComparisonResult } from '@/domain/models/calculation';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import {
  COMPARISON_TABLE_CAPTION,
  NO_SCENARIOS_MESSAGE,
  NO_SCENARIOS_TO_COMPARE_MESSAGE,
  SELECT_SCENARIO_PROMPT,
} from '@/pages/scenarios-messages';
import { COST_CARD_TITLE, ENERGY_CARD_TITLE } from '@/pages/simulator-messages';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import { createManualTimers, goTo, rawSnapshotOf } from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { exportFromSettings, exportText, type DownloadSpy } from '../support/data-management';
import {
  createSpyStorage,
  createThrowingStorage,
  type SpyStorage,
} from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

const SETTINGS = DEMO_DATA.settings;
const DEMO_APPLIANCES = DEMO_DATA.appliances;

const LESS_AC: Scenario = {
  id: 'sc-less-ac',
  name: 'Less AC',
  description: 'AC four hours, laptop two',
  applianceOverrides: { 'demo-ac': { hoursPerDay: 4 }, 'demo-laptop': { hoursPerDay: 2 } },
  createdAt: '2020-01-01T08:15:00.000Z',
};
const TWO_AC: Scenario = {
  id: 'sc-two-ac',
  name: 'Two AC',
  description: '',
  applianceOverrides: { 'demo-ac': { quantity: 2 } },
  createdAt: '2020-02-01T12:30:00.000Z',
};
const NO_LAPTOP: Scenario = {
  id: 'sc-no-laptop',
  name: 'No laptop',
  description: 'Laptop off',
  applianceOverrides: { 'demo-laptop': { isExcluded: true } },
  createdAt: '2020-03-01T23:05:00.000Z',
};
const AC_OFF: Scenario = {
  id: 'sc-ac-off',
  name: 'AC off',
  description: 'Only touches the AC',
  applianceOverrides: { 'demo-ac': { isExcluded: true } },
  createdAt: '2020-04-01T00:00:00.000Z',
};
const SEEDED = [LESS_AC, TWO_AC, NO_LAPTOP, AC_OFF] as const;

const dataWith = (overrides: Partial<PersistedData>): PersistedData => ({
  ...DEMO_DATA,
  isDemoData: false,
  ...overrides,
});

type User = ReturnType<typeof userEvent.setup>;

interface AppSetup {
  readonly storage: SpyStorage;
  readonly manual: ReturnType<typeof createManualTimers>;
  readonly download: DownloadSpy;
  readonly user: User;
  readonly unmount: () => void;
}

/** The real app on `hash` with `data` already stored and manual controller timers. */
function setup(
  data: PersistedData = dataWith({ scenarios: SEEDED }),
  hash = '#/scenarios',
  existing?: SpyStorage
): AppSetup {
  const manual = createManualTimers();
  const storage = existing ?? createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(data) });
  const download: DownloadSpy = vi.fn<(fileName: string, text: string) => void>();
  const view = renderApp({ hash, storage, timers: manual.timers, download });
  return { storage, manual, download, user: userEvent.setup(), unmount: view.unmount };
}

// ---------- expected values from the domain ----------

function textOf(value: FormattedValue): string {
  if (value.kind === 'error') throw new Error('Formatter returned an error value');
  return value.text;
}

function compare(
  appliances: readonly Appliance[],
  overrides: OverrideMap,
  settings: ElectricitySettings = SETTINGS
): ComparisonResult {
  const outcome = compareScenario(appliances, overrides, settings);
  if (!outcome.ok) throw new Error('compareScenario failed');
  return outcome.value;
}

/** The strings the Scenarios page shows for one Scenario, as the Formatter renders them. */
function expectedStrings(result: ComparisonResult) {
  return {
    baselineEnergy: textOf(formatEnergy(result.baselineEnergyKwh)),
    simulatedEnergy: textOf(formatEnergy(result.simulatedEnergyKwh)),
    energyDifference: textOf(formatEnergy(result.energyDifferenceKwh)),
    energyPercentage: textOf(formatPercentageChange(result.energyPercentageDifference)),
    baselineCost: textOf(formatCost(result.baselineEstimatedCost)),
    simulatedCost: textOf(formatCost(result.simulatedEstimatedCost)),
    costDifference: textOf(formatCost(result.costDifference)),
    costPercentage: textOf(formatPercentageChange(result.costPercentageDifference)),
  };
}

// ---------- DOM readers ----------

const card = (name: string): HTMLElement => screen.getByRole('article', { name });
const cardNames = (): string[] =>
  screen
    .getAllByRole('article')
    .map((article) => within(article).getByRole('heading').textContent ?? '');
const compareBox = (name: string): HTMLElement =>
  screen.getByRole('checkbox', { name: `Compare ${name}` });
const table = (): HTMLElement => screen.getByRole('table', { name: COMPARISON_TABLE_CAPTION });
const columnNames = (): string[] =>
  within(table())
    .getAllByRole('columnheader')
    .map((header) => (header.textContent ?? '').split('Created')[0] ?? '');

/** Cell texts of one quantity block: 0 = energy, 1 = cost. Rows: total, difference, percentage, change. */
function blockCells(block: 0 | 1): string[][] {
  const body = table().querySelectorAll('tbody')[block];
  if (body === undefined) throw new Error('no table body');
  return Array.from(body.querySelectorAll('tr'))
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent ?? ''));
}

/** The text of the `<dd>` that follows the `<dt>` named `term` inside `root`. */
function termValue(root: HTMLElement, term: string): string {
  const label = within(root).getByText(term, { selector: 'dt' });
  return label.nextElementSibling?.textContent ?? '';
}

function expectCardShows(name: string, result: ComparisonResult): void {
  const strings = expectedStrings(result);
  const article = card(name);
  expect(termValue(article, ENERGY_CARD_TITLE)).toBe(strings.simulatedEnergy);
  expect(termValue(article, COST_CARD_TITLE)).toBe(strings.simulatedCost);
}

/** Checks every table cell of the selected columns (Baseline first) against the domain results. */
function expectTableShows(results: readonly ComparisonResult[]): void {
  const [energy, cost] = [blockCells(0), blockCells(1)];
  const strings = results.map(expectedStrings);
  const first = strings[0];
  if (first === undefined) throw new Error('no results');
  expect(energy[0]).toEqual([first.baselineEnergy, ...strings.map((s) => s.simulatedEnergy)]);
  expect(cost[0]).toEqual([first.baselineCost, ...strings.map((s) => s.simulatedCost)]);
  strings.forEach((s, column) => {
    expect(energy[1]?.[column + 1]).toContain(s.energyDifference);
    expect(cost[1]?.[column + 1]).toContain(s.costDifference);
    expect(energy[2]?.[column + 1]).toBe(s.energyPercentage);
    expect(cost[2]?.[column + 1]).toBe(s.costPercentage);
  });
}

// ---------- stored snapshot readers ----------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function member(raw: string | null, key: string): unknown {
  const parsed: unknown = JSON.parse(raw ?? 'null');
  if (!isRecord(parsed)) throw new Error('document is not an object');
  return parsed[key];
}

function storedScenarios(storage: SpyStorage): Scenario[] {
  const scenarios = member(storage.peek(SNAPSHOT_STORAGE_KEY), 'scenarios');
  if (!Array.isArray(scenarios)) throw new Error('no stored scenarios');
  return scenarios as Scenario[];
}

const snapshotWrites = (storage: SpyStorage): number =>
  storage.callsForKey(SNAPSHOT_STORAGE_KEY).filter((call) => call.method === 'setItem').length;

// ---------- user flows ----------

async function createViaPage(user: User, name: string, description = ''): Promise<void> {
  await user.click(screen.getAllByRole('button', { name: 'Create scenario' })[0] as HTMLElement);
  const dialog = screen.getByRole('dialog', { name: 'Create scenario' });
  await user.type(within(dialog).getByLabelText(/Scenario name/), name);
  if (description !== '')
    await user.type(within(dialog).getByLabelText(/Description/), description);
  await user.click(within(dialog).getByRole('button', { name: 'Create scenario' }));
}

async function renameViaPage(user: User, from: string, to: string): Promise<void> {
  await user.click(screen.getByRole('button', { name: `Rename ${from}` }));
  const dialog = screen.getByRole('dialog', { name: 'Rename scenario' });
  const name = within(dialog).getByLabelText(/Scenario name/);
  await user.clear(name);
  await user.type(name, to);
  await user.click(within(dialog).getByRole('button', { name: 'Rename scenario' }));
}

async function deleteViaPage(user: User, name: string): Promise<void> {
  await user.click(screen.getByRole('button', { name: `Delete ${name}` }));
  const dialog = screen.getByRole('dialog', { name: 'Delete scenario' });
  await user.click(within(dialog).getByRole('button', { name: 'Delete scenario' }));
}

async function saveAsNew(user: User, name: string): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Save as new scenario' }));
  const dialog = screen.getByRole('dialog', { name: 'Save as new scenario' });
  await user.type(within(dialog).getByLabelText(/Scenario name/), name);
  await user.click(within(dialog).getByRole('button', { name: 'Save scenario' }));
}

async function openInSimulator(user: User, name: string): Promise<void> {
  await user.click(screen.getByRole('link', { name: `Open in Simulator: ${name}` }));
  await screen.findByRole('heading', { level: 1, name: 'Simulator' });
}

const simInput = (label: string): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(label);
const simType = (label: string, value: string): void => {
  fireEvent.change(simInput(label), { target: { value } });
};

interface ApplianceEdit {
  readonly power?: string;
  readonly hours?: string;
  readonly days?: string;
  readonly quantity?: string;
}

async function replaceText(user: User, field: HTMLElement, value: string): Promise<void> {
  await user.clear(field);
  await user.type(field, value);
}

async function editAppliance(user: User, name: string, edit: ApplianceEdit): Promise<void> {
  await goTo('#/appliances', 'Appliances');
  await user.click(screen.getByRole('button', { name: `Edit ${name}` }));
  const dialog = screen.getByRole('dialog', { name: 'Edit appliance' });
  const fields: readonly [RegExp, string | undefined][] = [
    [/^Power/, edit.power],
    [/^Hours per day/, edit.hours],
    [/^Days per billing period/, edit.days],
    [/^Quantity/, edit.quantity],
  ];
  for (const [label, value] of fields) {
    if (value !== undefined) await replaceText(user, within(dialog).getByLabelText(label), value);
  }
  await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  expect(screen.queryByRole('dialog')).toBeNull();
}

async function setTariff(user: User, tariff: string): Promise<void> {
  await goTo('#/settings', 'Settings');
  await replaceText(user, screen.getByLabelText(/^Tariff/), tariff);
  await user.click(screen.getByRole('button', { name: 'Save settings' }));
}

// =====================================================================================
describe('1. Scenario operations end to end (17.x)', () => {
  it('creates a Scenario from the Scenarios page: empty Overrides, optional description, ISO timestamp, listed first (17.1, 17.2, 17.8, 17.9, 17.12)', async () => {
    const { user, storage, manual } = setup();
    const before = Date.now();
    await user.click(screen.getAllByRole('button', { name: 'Create scenario' })[0] as HTMLElement);
    const dialog = screen.getByRole('dialog', { name: 'Create scenario' });
    await user.click(within(dialog).getByRole('button', { name: 'Create scenario' }));
    // 17.9: the dialog stays open, the error is next to the field, nothing was stored.
    expect(screen.getByRole('dialog', { name: 'Create scenario' })).toBeVisible();
    expect(within(dialog).getByLabelText(/Scenario name/)).toHaveAttribute('aria-invalid', 'true');
    manual.runAll();
    expect(storedScenarios(storage)).toHaveLength(4);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await createViaPage(user, '  Weekend  ', 'Low use');
    const after = Date.now();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cardNames()).toEqual(['Weekend', 'AC off', 'No laptop', 'Two AC', 'Less AC']);
    manual.runAll();
    const created = storedScenarios(storage).find((scenario) => scenario.name === 'Weekend');
    expect(created).toBeDefined();
    expect(created).toEqual({
      id: expect.stringMatching(/\S+/),
      name: 'Weekend',
      description: 'Low use',
      applianceOverrides: {},
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/),
    });
    const createdAt = Date.parse(created?.createdAt ?? '');
    expect(createdAt).toBeGreaterThanOrEqual(before);
    expect(createdAt).toBeLessThanOrEqual(after);
    // A Scenario without Overrides has Baseline totals, shown with the Formatter's strings.
    expectCardShows('Weekend', compare(DEMO_APPLIANCES, {}));
    expect(within(card('Weekend')).getByText('Low use')).toBeVisible();
  });

  it('creates a Scenario with no description and shows no description text (17.1)', async () => {
    const { user, storage, manual } = setup(dataWith({ scenarios: [] }));
    expect(screen.getByText(NO_SCENARIOS_MESSAGE)).toBeVisible();
    await createViaPage(user, 'Plain');
    const article = card('Plain');
    // Heading, creation line, the dl and the controls: no description paragraph.
    expect(article.querySelectorAll('p')).toHaveLength(1);
    expect(within(article).getByText(/^Created/)).toBeVisible();
    manual.runAll();
    expect(storedScenarios(storage)[0]?.description).toBe('');
  });

  it('allows two Scenarios with the same name, each with its own id (17.2 has no uniqueness rule)', async () => {
    const { user, storage, manual } = setup(dataWith({ scenarios: [] }));
    await createViaPage(user, 'Same');
    await createViaPage(user, 'Same');
    expect(screen.getAllByRole('article', { name: 'Same' })).toHaveLength(2);
    manual.runAll();
    const stored = storedScenarios(storage);
    expect(stored.map((scenario) => scenario.name)).toEqual(['Same', 'Same']);
    expect(new Set(stored.map((scenario) => scenario.id)).size).toBe(2);
  });

  it('creates from the Simulator with only the overridden fields and lists it first (17.1, 17.12)', async () => {
    const { user, storage, manual } = setup(dataWith({ scenarios: SEEDED }), '#/simulator');
    simType('Hours per day: AC', '4');
    simType('Quantity: Laptop', '2');
    await saveAsNew(user, 'From simulator');
    await goTo('#/scenarios', 'Scenarios');
    expect(cardNames()[0]).toBe('From simulator');
    manual.runAll();
    const saved = storedScenarios(storage).find((scenario) => scenario.name === 'From simulator');
    expect(saved?.applianceOverrides).toEqual({
      'demo-ac': { hoursPerDay: 4 },
      'demo-laptop': { quantity: 2 },
    });
    expect(Object.keys(saved ?? {}).sort()).toEqual([
      'applianceOverrides',
      'createdAt',
      'description',
      'id',
      'name',
    ]);
    expectCardShows(
      'From simulator',
      compare(DEMO_APPLIANCES, { 'demo-ac': { hoursPerDay: 4 }, 'demo-laptop': { quantity: 2 } })
    );
  });

  it('renames a Scenario and keeps id, description, createdAt and Overrides (17.4)', async () => {
    const { user, storage, manual } = setup();
    manual.runAll();
    const before = storedScenarios(storage).find((scenario) => scenario.id === LESS_AC.id);
    await renameViaPage(user, 'Less AC', 'Much less AC');
    expect(screen.queryByRole('article', { name: 'Less AC' })).toBeNull();
    manual.runAll();
    const after = storedScenarios(storage).find((scenario) => scenario.id === LESS_AC.id);
    expect(after).toEqual({ ...before, name: 'Much less AC' });
    expect(after).toEqual({ ...LESS_AC, name: 'Much less AC' });
    expectCardShows('Much less AC', compare(DEMO_APPLIANCES, LESS_AC.applianceOverrides));
    expect(within(card('Much less AC')).getByText(LESS_AC.description)).toBeVisible();
    // The order does not depend on the name.
    expect(cardNames()).toEqual(['AC off', 'No laptop', 'Two AC', 'Much less AC']);
  });

  it('keeps the dialog open on an invalid rename and stores nothing (17.9)', async () => {
    const { user, storage, manual } = setup();
    await user.click(screen.getByRole('button', { name: 'Rename Two AC' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename scenario' });
    await user.clear(within(dialog).getByLabelText(/Scenario name/));
    await user.click(within(dialog).getByRole('button', { name: 'Rename scenario' }));
    expect(screen.getByRole('dialog', { name: 'Rename scenario' })).toBeVisible();
    expect(within(dialog).getByLabelText(/Scenario name/)).toHaveAttribute('aria-invalid', 'true');
    manual.runAll();
    expect(storedScenarios(storage)).toEqual(SEEDED);
  });

  it('names the Scenario in the delete dialog; Cancel changes nothing; confirm removes it from list, selection and storage (17.5, 17.6, 17.11)', async () => {
    const { user, storage, manual } = setup();
    await user.click(compareBox('Two AC'));
    await user.click(compareBox('Less AC'));
    expect(columnNames()).toEqual(['Baseline', 'Two AC', 'Less AC']);

    await user.click(screen.getByRole('button', { name: 'Delete Two AC' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete scenario' });
    expect(dialog).toHaveTextContent('Two AC');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    manual.runAll();
    expect(storedScenarios(storage)).toEqual(SEEDED);
    expect(columnNames()).toEqual(['Baseline', 'Two AC', 'Less AC']);

    await deleteViaPage(user, 'Two AC');
    expect(screen.queryByRole('article', { name: 'Two AC' })).toBeNull();
    expect(columnNames()).toEqual(['Baseline', 'Less AC']);
    manual.runAll();
    expect(storedScenarios(storage)).toEqual([LESS_AC, NO_LAPTOP, AC_OFF]);
    // The Baseline appliances are unchanged in storage.
    expect(member(storage.peek(SNAPSHOT_STORAGE_KEY), 'appliances')).toEqual(DEMO_APPLIANCES);
  });

  it('sorts newest first, breaking ties by id, and shows the local date as YYYY-MM-DD HH:mm (17.7)', () => {
    const at = '2021-05-05T05:05:00.000Z';
    setup(
      dataWith({
        scenarios: [
          { ...TWO_AC, id: 'tie-b', name: 'Tie B', createdAt: at },
          { ...TWO_AC, id: 'tie-a', name: 'Tie A', createdAt: at },
          LESS_AC,
          NO_LAPTOP,
        ],
      })
    );
    expect(cardNames()).toEqual(['Tie A', 'Tie B', 'No laptop', 'Less AC']);
    for (const scenario of [LESS_AC, NO_LAPTOP]) {
      const time = within(card(scenario.name)).getByText(formatScenarioDate(scenario.createdAt));
      expect(time.tagName).toBe('TIME');
      expect(time).toHaveAttribute('datetime', scenario.createdAt);
      expect(time.textContent).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    }
  });

  it('enforces the 50-Scenario limit from both entry points (17.13)', async () => {
    const forty9: Scenario[] = Array.from({ length: 49 }, (_, index) => ({
      id: `s-${String(index).padStart(2, '0')}`,
      name: `Scenario ${index}`,
      description: '',
      applianceOverrides: {},
      createdAt: '2020-01-01T00:00:00.000Z',
    }));
    const { user, storage, manual } = setup(dataWith({ scenarios: forty9 }));
    expect(within(screen.getByRole('main')).queryByText(SCENARIO_LIMIT_MESSAGE)).toBeNull();
    await createViaPage(user, 'The fiftieth');
    expect(screen.getAllByRole('article')).toHaveLength(50);
    // Scenarios page entry point: message shown, create control disabled, nothing more created.
    expect(within(screen.getByRole('main')).getByText(SCENARIO_LIMIT_MESSAGE)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create scenario' })).toBeDisabled();
    manual.runAll();
    expect(storedScenarios(storage)).toHaveLength(50);

    // Simulator entry point ("Save as new scenario"): rejected with the message, none created.
    await goTo('#/simulator', 'Simulator');
    simType('Hours per day: AC', '4');
    await saveAsNew(user, 'One too many');
    const dialog = screen.getByRole('dialog', { name: 'Save as new scenario' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(SCENARIO_LIMIT_MESSAGE);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    manual.runAll();
    expect(storedScenarios(storage)).toHaveLength(50);
    await goTo('#/scenarios', 'Scenarios');
    expect(screen.getAllByRole('article')).toHaveLength(50);
    expect(screen.queryByRole('article', { name: 'One too many' })).toBeNull();

    // Deleting one frees a place again.
    await deleteViaPage(user, 'Scenario 0');
    expect(within(screen.getByRole('main')).queryByText(SCENARIO_LIMIT_MESSAGE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Create scenario' })).toBeEnabled();
  });
});

// =====================================================================================
describe('2. Baseline changes update Scenario results (19.x)', () => {
  it('recalculates cards and the comparison after an Appliance edit, keeping the Overrides (19.1, 19.5)', async () => {
    const { user } = setup(dataWith({ scenarios: [LESS_AC, TWO_AC] }));

    await editAppliance(user, 'AC', { power: '600', hours: '6', days: '20', quantity: '2' });
    // No timers were run and no reload happened: the result is in the render.
    await goTo('#/scenarios', 'Scenarios');
    const edited = DEMO_APPLIANCES.map((appliance) =>
      appliance.id === 'demo-ac'
        ? { ...appliance, powerWatts: 600, hoursPerDay: 6, daysPerPeriod: 20, quantity: 2 }
        : appliance
    );
    const lessAc = compare(edited, LESS_AC.applianceOverrides);
    const twoAc = compare(edited, TWO_AC.applianceOverrides);
    expectCardShows('Less AC', lessAc);
    expectCardShows('Two AC', twoAc);
    // Literal cross-check: AC 600 W × 4 h (override) × 20 d × 2 = 96 kWh, laptop 65 W × 2 h × 30 = 3,9, lamp 3.
    expect(expectedStrings(lessAc).simulatedEnergy).toBe('102,90 kWh');
    expect(termValue(card('Less AC'), ENERGY_CARD_TITLE)).toBe('102,90 kWh');
    // The edited Baseline fields apply wherever no Override exists (19.1): days 20 and quantity 2
    // are used by "Less AC", which overrides only the hours.
    await user.click(compareBox('Less AC'));
    await user.click(compareBox('Two AC'));
    expectTableShows([lessAc, twoAc]);
  });

  it('recalculates every Scenario and the table after a tariff change (19.5)', async () => {
    const { user } = setup(dataWith({ scenarios: [LESS_AC, NO_LAPTOP] }));
    await setTariff(user, '2000');
    await goTo('#/scenarios', 'Scenarios');
    const settings = { ...SETTINGS, tariffPerKwh: 2000 };
    const lessAc = compare(DEMO_APPLIANCES, LESS_AC.applianceOverrides, settings);
    const noLaptop = compare(DEMO_APPLIANCES, NO_LAPTOP.applianceOverrides, settings);
    expectCardShows('Less AC', lessAc);
    expectCardShows('No laptop', noLaptop);
    // Less AC: AC 60 + laptop 3,9 + lamp 3 = 66,9 kWh; the cost follows the new tariff: × 2.000.
    expect(termValue(card('Less AC'), COST_CARD_TITLE)).toBe('Rp133.800');
    await user.click(compareBox('Less AC'));
    await user.click(compareBox('No laptop'));
    expectTableShows([lessAc, noLaptop]);
  });

  it('includes an added and a duplicated Appliance without Overrides in every Scenario (19.2, 4.4)', async () => {
    const { user, storage, manual } = setup(dataWith({ scenarios: [LESS_AC, TWO_AC] }));
    await goTo('#/appliances', 'Appliances');
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    const dialog = screen.getByRole('dialog', { name: 'Add appliance' });
    await user.type(within(dialog).getByLabelText(/^Name/), 'Fan');
    await user.selectOptions(within(dialog).getByLabelText(/^Category/), 'Cooling');
    await user.type(within(dialog).getByLabelText(/^Power/), '50');
    await user.type(within(dialog).getByLabelText(/^Hours per day/), '4');
    await user.click(within(dialog).getByRole('button', { name: 'Save appliance' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Duplicate LED lamp' }));

    manual.runAll();
    const stored = member(storage.peek(SNAPSHOT_STORAGE_KEY), 'appliances');
    if (!Array.isArray(stored)) throw new Error('no stored appliances');
    expect(stored).toHaveLength(5);
    // Neither new Appliance has an Override in any Scenario.
    expect(storedScenarios(storage)).toEqual([LESS_AC, TWO_AC]);

    await goTo('#/scenarios', 'Scenarios');
    const appliances = stored as Appliance[];
    expectCardShows('Less AC', compare(appliances, LESS_AC.applianceOverrides));
    expectCardShows('Two AC', compare(appliances, TWO_AC.applianceOverrides));
    // Fan: 50 W × 4 h × 30 d = 6 kWh; the lamp copy adds 3 kWh. Two AC: 258,60 + 6 + 3.
    expect(termValue(card('Two AC'), ENERGY_CARD_TITLE)).toBe('267,60 kWh');
    await user.click(compareBox('Two AC'));
    expectTableShows([compare(appliances, TWO_AC.applianceOverrides)]);
  });

  it('removes a deleted Appliance from every Scenario, keeps emptied Scenarios and other Overrides (3.3, 19.4)', async () => {
    const { user, storage, manual } = setup();
    await goTo('#/appliances', 'Appliances');
    await user.click(screen.getByRole('button', { name: 'Delete AC' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete appliance' });
    // LESS_AC, TWO_AC and AC_OFF hold an Override for the AC.
    expect(dialog).toHaveTextContent('It has overrides in 3 saved scenarios.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete appliance' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    manual.runAll();
    expect(storedScenarios(storage)).toEqual([
      { ...LESS_AC, applianceOverrides: { 'demo-laptop': { hoursPerDay: 2 } } },
      { ...TWO_AC, applianceOverrides: {} },
      NO_LAPTOP,
      { ...AC_OFF, applianceOverrides: {} },
    ]);
    expect(
      (member(storage.peek(SNAPSHOT_STORAGE_KEY), 'appliances') as Appliance[]).map((a) => a.id)
    ).toEqual(['demo-laptop', 'demo-led-lamp']);

    await goTo('#/scenarios', 'Scenarios');
    expect(cardNames()).toEqual(['AC off', 'No laptop', 'Two AC', 'Less AC']);
    const remaining = DEMO_APPLIANCES.filter((appliance) => appliance.id !== 'demo-ac');
    expectCardShows('Less AC', compare(remaining, { 'demo-laptop': { hoursPerDay: 2 } }));
    expectCardShows('Two AC', compare(remaining, {}));
    expectCardShows('AC off', compare(remaining, {}));
    expectCardShows('No laptop', compare(remaining, NO_LAPTOP.applianceOverrides));
    await user.click(compareBox('Less AC'));
    await user.click(compareBox('AC off'));
    expectTableShows([
      compare(remaining, { 'demo-laptop': { hoursPerDay: 2 } }),
      compare(remaining, {}),
    ]);
    // 19.4: with the AC gone, the emptied Scenario equals the Baseline (no difference).
    expect(blockCells(0)[1]?.[2]).toContain('0,00 kWh');
  });

  it('keeps an Override of another Appliance unchanged when an Appliance is edited (19.4)', async () => {
    const { user, storage, manual } = setup();
    await editAppliance(user, 'Laptop', { hours: '5' });
    manual.runAll();
    expect(storedScenarios(storage)).toEqual(SEEDED);
  });

  it('strips an Override of a missing Appliance when the Scenario is opened in the Simulator (19.3, DP-12)', async () => {
    const orphan: Scenario = {
      ...LESS_AC,
      applianceOverrides: { 'demo-ac': { hoursPerDay: 4 }, ghost: { quantity: 9 } },
    };
    const { user, storage, manual } = setup(dataWith({ scenarios: [orphan] }));
    // The orphan loads and is ignored by the calculation (19.3).
    expectCardShows('Less AC', compare(DEMO_APPLIANCES, { 'demo-ac': { hoursPerDay: 4 } }));
    await openInSimulator(user, 'Less AC');
    expect(simInput('Hours per day: AC').value).toBe('4');
    manual.runAll();
    expect(storedScenarios(storage)).toEqual([orphan]);
    await user.click(screen.getByRole('button', { name: 'Update scenario "Less AC"' }));
    const dialog = screen.getByRole('dialog', { name: 'Update scenario' });
    await user.click(within(dialog).getByRole('button', { name: 'Update scenario' }));
    manual.runAll();
    expect(storedScenarios(storage)).toEqual([
      { ...orphan, applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } } },
    ]);
  });
});

// =====================================================================================
describe('3. Comparison view (18.x)', () => {
  it('shows the Baseline first and three Scenarios in the order the user selected them, with every value (18.1–18.4, DP-29)', async () => {
    const { user } = setup();
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    for (const name of ['No laptop', 'Less AC', 'Two AC']) await user.click(compareBox(name));
    expect(columnNames()).toEqual(['Baseline', 'No laptop', 'Less AC', 'Two AC']);
    const columns = [NO_LAPTOP, LESS_AC, TWO_AC];
    expect(columnNames()).toHaveLength(4);
    expect(table().textContent).toContain(formatScenarioDate(NO_LAPTOP.createdAt));
    expectTableShows(
      columns.map((scenario) => compare(DEMO_APPLIANCES, scenario.applianceOverrides))
    );
    // Literal cross-check of the Two AC column: 258,60 kWh and +86,6 % for energy and cost.
    expect(blockCells(0)[0]?.[3]).toBe('258,60 kWh');
    expect(blockCells(0)[2]?.[3]).toBe('+86,6%');
    expect(blockCells(1)[2]?.[3]).toBe('+86,6%');
    // A fourth selection is allowed (at least 3 are required).
    await user.click(compareBox('AC off'));
    expect(columnNames()).toEqual(['Baseline', 'No laptop', 'Less AC', 'Two AC', 'AC off']);
  });

  it('removes a deselected column, keeps the others unchanged and allows selecting it again at the end (18.7)', async () => {
    const { user } = setup();
    for (const name of ['Less AC', 'Two AC', 'No laptop']) await user.click(compareBox(name));
    const before = blockCells(0).map((row) => [...row]);
    await user.click(compareBox('Two AC'));
    expect(columnNames()).toEqual(['Baseline', 'Less AC', 'No laptop']);
    expect(blockCells(0)[0]).toEqual([before[0]?.[0], before[0]?.[1], before[0]?.[3]]);
    await user.click(compareBox('Two AC'));
    expect(columnNames()).toEqual(['Baseline', 'Less AC', 'No laptop', 'Two AC']);
    for (const name of ['Less AC', 'Two AC', 'No laptop']) await user.click(compareBox(name));
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('drops a deleted Scenario from the comparison and keeps the remaining ones displayed (17.6, 18.8)', async () => {
    const { user } = setup();
    for (const name of ['Less AC', 'Two AC', 'No laptop']) await user.click(compareBox(name));
    await deleteViaPage(user, 'Two AC');
    expect(columnNames()).toEqual(['Baseline', 'Less AC', 'No laptop']);
    expectTableShows([
      compare(DEMO_APPLIANCES, LESS_AC.applianceOverrides),
      compare(DEMO_APPLIANCES, NO_LAPTOP.applianceOverrides),
    ]);
    expect(compareBox('Less AC')).toBeChecked();
    expect(compareBox('No laptop')).toBeChecked();
    // Deleting the last selected ones returns to the prompt.
    await deleteViaPage(user, 'Less AC');
    await deleteViaPage(user, 'No laptop');
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
  });

  it('does not persist the selection: leaving the page, a new render from storage and no storage write (A-50)', async () => {
    const { user, storage, manual, unmount } = setup();
    manual.runAll();
    storage.clearCalls();
    await user.click(compareBox('Less AC'));
    await user.click(compareBox('Two AC'));
    expect(screen.getByRole('table')).toBeVisible();
    manual.runAll();
    expect(snapshotWrites(storage)).toBe(0);

    await goTo('#/dashboard', 'Dashboard');
    await goTo('#/scenarios', 'Scenarios');
    expect(compareBox('Less AC')).not.toBeChecked();
    expect(compareBox('Two AC')).not.toBeChecked();
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();

    await user.click(compareBox('Less AC'));
    unmount();
    setup(undefined, '#/scenarios', storage);
    expect(compareBox('Less AC')).not.toBeChecked();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows the Not_Applicable_Indicator for a zero Baseline in energy and cost (18.4)', async () => {
    const { user } = setup(
      dataWith({ appliances: [], scenarios: [{ ...TWO_AC, applianceOverrides: {} }] })
    );
    await user.click(compareBox('Two AC'));
    const [energy, cost] = [blockCells(0), blockCells(1)];
    expect(energy[0]).toEqual(['0,00 kWh', '0,00 kWh']);
    expect(energy[2]?.[1]).toBe(NOT_APPLICABLE_TEXT);
    expect(cost[2]?.[1]).toBe(NOT_APPLICABLE_TEXT);
  });

  it('shows a number for one Percentage_Change and the indicator for the other when only the cost Baseline is zero (18.4)', async () => {
    const zeroTariff: ElectricitySettings = {
      ...SETTINGS,
      tariffPerKwh: 0,
      isExampleTariff: false,
    };
    const { user } = setup(dataWith({ settings: zeroTariff, scenarios: [LESS_AC] }));
    await user.click(compareBox('Less AC'));
    const result = compare(DEMO_APPLIANCES, LESS_AC.applianceOverrides, zeroTariff);
    expect(result.costPercentageDifference).toBeNull();
    expect(result.energyPercentageDifference).not.toBeNull();
    expect(blockCells(0)[2]?.[1]).toBe(expectedStrings(result).energyPercentage);
    expect(blockCells(0)[2]?.[1]).not.toBe(NOT_APPLICABLE_TEXT);
    expect(blockCells(1)[2]?.[1]).toBe(NOT_APPLICABLE_TEXT);
  });

  it('shows the same strings as the Simulator for the same Overrides, Baseline and Tariff (18.4, 18.5)', async () => {
    const { user } = setup(dataWith({ scenarios: [LESS_AC, TWO_AC, NO_LAPTOP] }));
    // 1. Read the Simulator's strings after opening each Scenario.
    const fromSimulator: Record<string, { energy: string[]; cost: string[] }> = {};
    for (const scenario of [LESS_AC, TWO_AC, NO_LAPTOP]) {
      await openInSimulator(user, scenario.name);
      const read = (title: string): string[] =>
        Array.from(screen.getByRole('region', { name: title }).querySelectorAll('dd')).map(
          (cell) => cell.textContent ?? ''
        );
      await waitFor(() => {
        expect(read(ENERGY_CARD_TITLE)).toHaveLength(5);
      });
      fromSimulator[scenario.id] = { energy: read(ENERGY_CARD_TITLE), cost: read(COST_CARD_TITLE) };
      await goTo('#/scenarios', 'Scenarios');
    }
    // 2. Compare with the Scenarios page: cards and the table. Simulator rows: Baseline,
    // Simulated, Difference, Percentage, Change.
    for (const name of ['Less AC', 'Two AC', 'No laptop']) await user.click(compareBox(name));
    const [energy, cost] = [blockCells(0), blockCells(1)];
    [LESS_AC, TWO_AC, NO_LAPTOP].forEach((scenario, index) => {
      const simulator = fromSimulator[scenario.id];
      expect(simulator).toBeDefined();
      const column = index + 1;
      // Total, difference, percentage and change cells equal the Simulator's values 1..4.
      expect(energy.map((row) => row[column])).toEqual(simulator?.energy.slice(1));
      expect(cost.map((row) => row[column])).toEqual(simulator?.cost.slice(1));
      expect(energy[0]?.[0]).toBe(simulator?.energy[0]);
      expect(cost[0]?.[0]).toBe(simulator?.cost[0]);
      expect(termValue(card(scenario.name), ENERGY_CARD_TITLE)).toBe(simulator?.energy[1]);
      expect(termValue(card(scenario.name), COST_CARD_TITLE)).toBe(simulator?.cost[1]);
    });
  });

  it('shows the empty states and the create control while no Scenarios exist (17.8, 18.9)', async () => {
    const { user } = setup(dataWith({ scenarios: [LESS_AC] }));
    await deleteViaPage(user, 'Less AC');
    expect(screen.getByText(NO_SCENARIOS_MESSAGE)).toBeVisible();
    expect(screen.getByText(NO_SCENARIOS_TO_COMPARE_MESSAGE)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Create scenario' })).toHaveLength(2);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(SELECT_SCENARIO_PROMPT)).toBeNull();
    await createViaPage(user, 'Back again');
    expect(screen.queryByText(NO_SCENARIOS_MESSAGE)).toBeNull();
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
  });

  it('shows the prompt and no difference values while nothing is selected (18.6)', () => {
    setup();
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('img', { name: /^(Decrease|Increase)$/ })).toBeNull();
  });
});

// =====================================================================================
describe('4. Navigation between Scenarios and Simulator (15.9, 15.17, 27.5)', () => {
  it('opens a Scenario in the Simulator with its Overrides and an Update control that names it', async () => {
    const { user } = setup();
    await openInSimulator(user, 'Less AC');
    expect(window.location.hash).toBe('#/simulator');
    expect(simInput('Hours per day: AC').value).toBe('4');
    expect(simInput('Hours per day: Laptop').value).toBe('2');
    expect(simInput('Hours per day: LED lamp').value).toBe('10');
    expect(screen.getByRole('button', { name: 'Update scenario "Less AC"' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save as new scenario' })).toBeEnabled();
  });

  it('shows a Scenario saved from the Simulator first on the Scenarios page', async () => {
    const { user } = setup(undefined, '#/simulator');
    simType('Quantity: AC', '3');
    await saveAsNew(user, 'Fresh');
    expect(screen.getByRole('button', { name: 'Update scenario "Fresh"' })).toBeEnabled();
    await goTo('#/scenarios', 'Scenarios');
    expect(cardNames()).toEqual(['Fresh', 'AC off', 'No laptop', 'Two AC', 'Less AC']);
    expectCardShows('Fresh', compare(DEMO_APPLIANCES, { 'demo-ac': { quantity: 3 } }));
  });

  it('clears the Working_Scenario when the Simulator is left and shows the Baseline on return (27.5)', async () => {
    const { user } = setup();
    await openInSimulator(user, 'Less AC');
    simType('Quantity: Laptop', '4');
    await goTo('#/scenarios', 'Scenarios');
    await goTo('#/simulator', 'Simulator');
    expect(simInput('Hours per day: AC').value).toBe('8');
    expect(simInput('Quantity: Laptop').value).toBe('1');
    expect(screen.queryByRole('button', { name: /^Update scenario/ })).toBeNull();
  });

  it('offers no way to open a deleted Scenario: its card and link are gone (15.17)', async () => {
    const { user } = setup();
    await deleteViaPage(user, 'Less AC');
    expect(screen.queryByRole('link', { name: 'Open in Simulator: Less AC' })).toBeNull();
    // The other links still lead to a linked Simulator.
    await openInSimulator(user, 'Two AC');
    expect(screen.getByRole('button', { name: 'Update scenario "Two AC"' })).toBeVisible();
    expect(simInput('Quantity: AC').value).toBe('2');
  });
});

// =====================================================================================
describe('5. Unconfirmed simulation leaves saved data and the Baseline untouched (15.5, 17.3)', () => {
  it('writes nothing and changes no Scenario while the user only edits in the Simulator', async () => {
    const { user, storage, manual } = setup();
    manual.runAll();
    storage.clearCalls();
    await openInSimulator(user, 'Less AC');
    simType('Hours per day: AC', '1');
    simType('Quantity: Laptop', '5');
    simType('Days per period: LED lamp', 'x');
    await user.click(screen.getByLabelText('Include in simulation: AC'));
    manual.runAll();
    expect(snapshotWrites(storage)).toBe(0);
    expect(storedScenarios(storage)).toEqual(SEEDED);
    await goTo('#/scenarios', 'Scenarios');
    expectCardShows('Less AC', compare(DEMO_APPLIANCES, LESS_AC.applianceOverrides));
    manual.runAll();
    expect(snapshotWrites(storage)).toBe(0);
  });

  it('cancelling the Update dialog changes nothing; confirming changes only the Overrides', async () => {
    const { user, storage, manual } = setup();
    manual.runAll();
    await openInSimulator(user, 'Less AC');
    simType('Quantity: AC', '2');
    const trigger = screen.getByRole('button', { name: 'Update scenario "Less AC"' });
    await user.click(trigger);
    await user.click(
      within(screen.getByRole('dialog', { name: 'Update scenario' })).getByRole('button', {
        name: 'Cancel',
      })
    );
    manual.runAll();
    expect(storedScenarios(storage)).toEqual(SEEDED);

    await user.click(trigger);
    await user.click(
      within(screen.getByRole('dialog', { name: 'Update scenario' })).getByRole('button', {
        name: 'Update scenario',
      })
    );
    manual.runAll();
    const updated = {
      'demo-ac': { hoursPerDay: 4, quantity: 2 },
      'demo-laptop': { hoursPerDay: 2 },
    };
    expect(storedScenarios(storage)).toEqual([
      { ...LESS_AC, applianceOverrides: updated },
      TWO_AC,
      NO_LAPTOP,
      AC_OFF,
    ]);
    await goTo('#/scenarios', 'Scenarios');
    expectCardShows('Less AC', compare(DEMO_APPLIANCES, updated));
    expect(within(card('Less AC')).getByText(LESS_AC.description)).toBeVisible();
    expect(cardNames()).toEqual(['AC off', 'No laptop', 'Two AC', 'Less AC']);
  });

  it('keeps Appliances and Settings equal in memory (export) and in storage through a full sequence', async () => {
    const { user, storage, manual, download } = setup();
    const initial = dataWith({ scenarios: SEEDED });
    await openInSimulator(user, 'Less AC');
    simType('Hours per day: AC', '2');
    await saveAsNew(user, 'Branch');
    simType('Quantity: AC', '4');
    // 15.15: after "Save as new scenario" the Update control names the new Scenario.
    await user.click(screen.getByRole('button', { name: 'Update scenario "Branch"' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Update scenario' })).getByRole('button', {
        name: 'Update scenario',
      })
    );
    await goTo('#/scenarios', 'Scenarios');
    await renameViaPage(user, 'Branch', 'Branch 2');
    await deleteViaPage(user, 'Two AC');
    manual.runAll();
    expect(member(storage.peek(SNAPSHOT_STORAGE_KEY), 'appliances')).toEqual(initial.appliances);
    expect(member(storage.peek(SNAPSHOT_STORAGE_KEY), 'settings')).toEqual(initial.settings);
    await goTo('#/settings', 'Settings');
    const exported = await exportFromSettings(user, download);
    expect(member(exported, 'appliances')).toEqual(member(exportText(initial), 'appliances'));
    expect(member(exported, 'settings')).toEqual(member(exportText(initial), 'settings'));
  });
});

// =====================================================================================
describe('6. Persistence of Scenario operations (20.1, 20.3, 20.5)', () => {
  it('stores create, rename, update and delete, and a new render from storage shows the same Scenarios', async () => {
    const { user, storage, manual, unmount } = setup();
    await createViaPage(user, 'Created', 'With text');
    manual.runAll();
    expect(storedScenarios(storage).map((scenario) => scenario.name)).toEqual([
      ...SEEDED.map((scenario) => scenario.name),
      'Created',
    ]);
    await renameViaPage(user, 'No laptop', 'No laptop 2');
    manual.runAll();
    expect(storedScenarios(storage).find((s) => s.id === NO_LAPTOP.id)).toEqual({
      ...NO_LAPTOP,
      name: 'No laptop 2',
    });
    await openInSimulator(user, 'Two AC');
    simType('Hours per day: AC', '3');
    await user.click(screen.getByRole('button', { name: 'Update scenario "Two AC"' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Update scenario' })).getByRole('button', {
        name: 'Update scenario',
      })
    );
    await goTo('#/scenarios', 'Scenarios');
    await deleteViaPage(user, 'AC off');
    manual.runAll();
    const stored = storedScenarios(storage);
    expect(stored.map((scenario) => scenario.id)).not.toContain(AC_OFF.id);
    expect(stored.find((s) => s.id === TWO_AC.id)?.applianceOverrides).toEqual({
      'demo-ac': { quantity: 2, hoursPerDay: 3 },
    });

    const namesBefore = cardNames();
    const cardsBefore = namesBefore.map((name) => card(name).textContent);
    unmount();
    setup(undefined, '#/scenarios', storage);
    expect(cardNames()).toEqual(namesBefore);
    expect(namesBefore.map((name) => card(name).textContent)).toEqual(cardsBefore);
    expect(storedScenarios(storage)).toEqual(stored);
  });

  it('keeps the in-memory result and shows the persistent warning when the write fails (20.5)', async () => {
    const storage = createThrowingStorage(null, {
      [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(dataWith({ scenarios: SEEDED })),
    });
    const { user, manual } = setup(undefined, '#/scenarios', storage);
    const rawBefore = storage.peek(SNAPSHOT_STORAGE_KEY);
    storage.failOn = { methods: ['setItem'], keys: [SNAPSHOT_STORAGE_KEY] };
    await createViaPage(user, 'Unsaved');
    act(() => {
      manual.runAll();
    });
    expect(card('Unsaved')).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Notifications' })).getByText(
        PERSISTENCE_WARNING_MESSAGE
      )
    ).toBeVisible();
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(rawBefore);
  });
});
