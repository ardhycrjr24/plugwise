/**
 * Task 24.2: application-level Appliance workflow suite. Everything runs through the real
 * application root (`renderApp`: same `prepareApp`, `App`, router, providers, StrictMode and
 * persistence controller as `main.tsx`) with injected storage, ids and manual controller timers,
 * hash navigation and the console guard on.
 *
 * `appliances-page.test.tsx` proves the page, form and dialogs in isolation (field ARIA wiring,
 * focus return of a single dialog, announcements, the double submit through `fireEvent.submit`).
 * This file covers what only the whole app shows: Dashboard, Scenarios and Simulator after each
 * change, the stored snapshot, reloads from it, write failures and a Session_Lock.
 *
 * Expected values are derived in the test from the domain summary and the Formatter; where a
 * literal is easy to work out by hand (PRD reference values) it is checked as well.
 *
 * Not reachable through the UI: the Working_Scenario cleanup of 3.3 (the Simulator route clears the
 * Working_Scenario when the user leaves it, and Delete exists only on the Appliances page). That
 * cascade is proven at reducer level in `tests/unit/app/app-reducer.test.ts`.
 * Not reachable either: the 200 limit reached while a form is already open (one tab, one user);
 * the service returns `reason: 'limit'` for it and the form shows the message (unit level).
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { APPLIANCE_LIMIT_MESSAGE, PERSISTENCE_WARNING_MESSAGE } from '@/app/hooks';
import { NOMINAL_POWER_HELP_TEXT } from '@/components/appliances/appliance-form-dialog';
import { DEMO_DATA_LABEL_TEXT } from '@/components/shared/demo-data-label';
import { buildBaselineSummary, compareScenarios } from '@/domain/calculations';
import { formatCost, formatEnergy } from '@/domain/formatting/format';
import { APPLIANCE_CATEGORIES, type Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { NO_APPLIANCES_MESSAGE } from '@/pages/dashboard-messages';
import {
  BASELINE_TERM,
  COST_CARD_TITLE,
  ENERGY_CARD_TITLE,
  SIMULATED_TERM,
} from '@/pages/simulator-messages';
import { SNAPSHOT_STORAGE_KEY } from '@/repositories/storage-keys';
import {
  announcementCount,
  bannerContaining,
  createManualTimers,
  goTo,
  rawSnapshotOf,
  settleAnnouncements,
} from '../support/app-persistence';
import { guardConsole } from '../support/console-guard';
import { expectedDashboard, formattedText, readDashboard } from '../support/dashboard-view';
import { lockedStorage } from '../support/data-management';
import {
  createSpyStorage,
  createThrowingStorage,
  type SpyStorage,
} from '../support/memory-storage';
import { renderApp } from '../support/render-app';

guardConsole();

type User = ReturnType<typeof userEvent.setup>;

const ID_FORMAT = /^[A-Za-z0-9_-]{1,100}$/;
/** Renders 200 rows and clicks through them; slow under coverage and machine load. */
const HEAVY_TEST_TIMEOUT_MS = 15_000;

/** AC at 4 h instead of 8 h: an Override on the demo AC. */
const LESS_AC: Scenario = {
  id: 'scenario-less-ac',
  name: 'Less AC',
  description: 'Four hours',
  applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
  createdAt: '2025-02-01T00:00:00.000Z',
};
/** Overrides on AC and Laptop. */
const MIXED: Scenario = {
  id: 'scenario-mixed',
  name: 'Mixed',
  description: '',
  applianceOverrides: { 'demo-ac': { hoursPerDay: 6 }, 'demo-laptop': { quantity: 2 } },
  createdAt: '2025-02-02T00:00:00.000Z',
};
/** Overrides only on the LED lamp. */
const LAMP_ONLY: Scenario = {
  id: 'scenario-lamp',
  name: 'Lamp only',
  description: '',
  applianceOverrides: { 'demo-led-lamp': { hoursPerDay: 2 } },
  createdAt: '2025-02-03T00:00:00.000Z',
};

/** Demo appliances, stored and touched (so the demonstration label is not involved). */
const dataWith = (overrides: Partial<PersistedData>): PersistedData => ({
  ...DEMO_DATA,
  isDemoData: false,
  ...overrides,
});
const WITH_SCENARIO = dataWith({ scenarios: [LESS_AC] });
const [DEMO_AC, DEMO_LAPTOP] = DEMO_DATA.appliances;
if (DEMO_AC === undefined || DEMO_LAPTOP === undefined) throw new Error('Demo data changed');

function manyAppliances(count: number): Appliance[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `bulk-${index}`,
    name: `Device ${index}`,
    category: 'Other' as const,
    powerWatts: 10,
    hoursPerDay: 1,
    daysPerPeriod: 30,
    quantity: 1,
  }));
}

interface AppOptions {
  readonly data?: PersistedData;
  readonly hash?: string;
  readonly storage?: SpyStorage;
}

/** The real app with `data` already stored (or empty storage: Demo_Data) and manual timers. */
function startApp(options: AppOptions = {}) {
  const storage =
    options.storage ??
    (options.data === undefined
      ? createSpyStorage()
      : createSpyStorage({ [SNAPSHOT_STORAGE_KEY]: rawSnapshotOf(options.data) }));
  const manual = createManualTimers();
  const view = renderApp({ storage, timers: manual.timers, hash: options.hash ?? '#/appliances' });
  return { ...view, storage, manual, user: userEvent.setup() };
}

// ---------- stored snapshot ----------

interface Stored {
  appliances: Appliance[];
  scenarios: Scenario[];
  isDemoData: boolean;
}

function storedOf(storage: SpyStorage): Stored {
  const raw = storage.peek(SNAPSHOT_STORAGE_KEY);
  if (raw === null) throw new Error('Nothing is stored');
  return JSON.parse(raw) as Stored;
}

/** Every snapshot string written under the snapshot key, parsed. */
function writtenSnapshots(storage: SpyStorage): Stored[] {
  return storage
    .callsOf('setItem')
    .filter((call) => call.key === SNAPSHOT_STORAGE_KEY)
    .map((call) => JSON.parse(call.value ?? 'null') as Stored);
}

function snapshotWriteCount(storage: SpyStorage): number {
  return writtenSnapshots(storage).length;
}

// ---------- Appliances page ----------

/** The seven display cells of a list row: name, category, power, hours, days, quantity, energy, cost. */
function listRows(): string[][] {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      Array.from(row.querySelectorAll('th, td'))
        .slice(0, 8)
        .map((cell) => cell.textContent ?? '')
    );
}

/** What the list must show for `data`, from the domain summary and the Formatter. */
function expectedListRows(data: PersistedData): string[][] {
  const outcome = buildBaselineSummary(data.appliances, data.settings);
  if (!outcome.ok) throw new Error('expected a valid summary');
  return data.appliances.map((appliance) => {
    const estimate = outcome.value.ranking.find((row) => row.applianceId === appliance.id);
    if (estimate === undefined) throw new Error(`no estimate for ${appliance.name}`);
    return [
      appliance.name,
      appliance.category,
      String(appliance.powerWatts),
      String(appliance.hoursPerDay),
      String(appliance.daysPerPeriod),
      String(appliance.quantity),
      formattedText(formatEnergy(estimate.energyKwh)),
      formattedText(formatCost(estimate.estimatedCost)),
    ];
  });
}

const rowNames = (): string[] => listRows().map((row) => row[0] ?? '');
const bodyRowCount = (): number => document.querySelectorAll('tbody tr').length;
const DEMO_LABEL = DEMO_DATA_LABEL_TEXT;

const button = (name: string): HTMLElement => screen.getByRole('button', { name });

function focused(): HTMLElement {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement) || element === document.body) {
    throw new Error('Focus is on the document body or on nothing');
  }
  return element;
}

// ---------- form ----------

type FieldKey = 'name' | 'category' | 'power' | 'hours' | 'days' | 'quantity' | 'description';

const FIELD_LABEL: Record<FieldKey, RegExp> = {
  name: /^Name/,
  category: /^Category/,
  power: /^Power/,
  hours: /^Hours per day/,
  days: /^Days per billing period/,
  quantity: /^Quantity/,
  description: /^Description/,
};

const dialogField = (key: FieldKey): HTMLElement =>
  within(screen.getByRole('dialog')).getByLabelText(FIELD_LABEL[key]);

/** Values that pass validation; a case replaces one of them. */
const VALID_VALUES: Record<FieldKey, string> = {
  name: 'Test fan',
  category: 'Cooling',
  power: '50',
  hours: '4',
  days: '30',
  quantity: '1',
  description: '',
};

async function setField(user: User, key: FieldKey, value: string): Promise<void> {
  const control = dialogField(key);
  if (key === 'category') {
    await user.selectOptions(control, value);
  } else {
    // A single change event carries the whole value; typing is covered by the add workflow.
    fireEvent.change(control, { target: { value } });
  }
}

/** Fills every field with `VALID_VALUES`, then the given values; `null` leaves a field untouched. */
async function fillForm(
  user: User,
  values: Partial<Record<FieldKey, string | null>> = {}
): Promise<void> {
  for (const key of Object.keys(VALID_VALUES) as FieldKey[]) {
    const value = key in values ? values[key] : VALID_VALUES[key];
    if (value === null || value === undefined) continue;
    if (key === 'days' || key === 'quantity') {
      // These two are prefilled; a change event replaces the prefilled text.
      fireEvent.change(dialogField(key), { target: { value } });
    } else {
      await setField(user, key, value);
    }
  }
}

/** The error text attached to a field through `aria-describedby`, or `null`. */
function errorOf(control: HTMLElement): string | null {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  for (const id of ids) {
    const element = document.getElementById(id);
    if (element !== null && id.endsWith('-error')) return element.textContent;
  }
  return null;
}

async function openAdd(user: User): Promise<void> {
  await user.click(button('Add appliance'));
  await screen.findByRole('dialog', { name: 'Add appliance' });
}

async function save(user: User): Promise<void> {
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Save / }));
}

// ---------- other pages ----------

function scenarioCard(name: string): HTMLElement {
  return screen.getByRole('article', { name });
}

function termValue(root: HTMLElement, term: string): string {
  const definition = within(root).getByText(term).nextElementSibling;
  if (definition === null) throw new Error(`no value for "${term}"`);
  return definition.textContent ?? '';
}

/** What a Scenario card must show, derived by the domain from `data`. */
function expectScenarioCard(data: PersistedData, scenario: Scenario): void {
  const outcome = compareScenarios(data.appliances, data.scenarios, data.settings);
  if (!outcome.ok) throw new Error('expected a valid comparison');
  const result = outcome.value.byScenarioId[scenario.id];
  if (result === undefined) throw new Error('expected a result for the scenario');
  const card = scenarioCard(scenario.name);
  expect(termValue(card, ENERGY_CARD_TITLE)).toBe(
    formattedText(formatEnergy(result.simulatedEnergyKwh))
  );
  expect(termValue(card, COST_CARD_TITLE)).toBe(
    formattedText(formatCost(result.simulatedEstimatedCost))
  );
}

function simulatorCard(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

// ---------- 1. add ----------

describe('add workflow (1.1–1.9, 26.10, 37.4)', () => {
  it('offers the seven labeled fields, the prefill of the stored billing period and exactly six categories', async () => {
    const { user } = startApp({
      data: dataWith({
        appliances: DEMO_DATA.appliances.map((appliance) => ({ ...appliance, daysPerPeriod: 28 })),
        settings: { ...DEMO_DATA.settings, billingPeriodDays: 28 },
      }),
    });
    await openAdd(user);
    const dialog = screen.getByRole('dialog', { name: 'Add appliance' });
    for (const key of Object.keys(FIELD_LABEL) as FieldKey[]) {
      expect(within(dialog).getByLabelText(FIELD_LABEL[key])).toBeInTheDocument();
    }
    // Six required fields and one optional (1.1).
    expect(within(dialog).getAllByText('(required)')).toHaveLength(6);
    expect(within(dialog).getByText('Description (optional)')).toBeInTheDocument();
    // 1.2: the billing period stored when the form opens, quantity 1, the rest empty.
    expect(dialogField('days')).toHaveValue('28');
    expect(dialogField('quantity')).toHaveValue('1');
    expect(dialogField('name')).toHaveValue('');
    expect(dialogField('power')).toHaveValue('');
    expect(dialogField('hours')).toHaveValue('');
    expect(dialogField('description')).toHaveValue('');
    // 1.3: the six categories, each once, no other value (the prompt is the hidden empty option).
    const values = within(dialogField('category') as HTMLElement)
      .getAllByRole('option', { hidden: true })
      .map((option) => (option as HTMLOptionElement).value);
    expect(values).toEqual(['', ...APPLIANCE_CATEGORIES]);
    expect(APPLIANCE_CATEGORIES).toHaveLength(6);
    // 12.3: the nominal-power help text is attached to the power input.
    const describedBy = (dialogField('power').getAttribute('aria-describedby') ?? '').split(' ');
    const helpTexts = describedBy.map((id) => document.getElementById(id)?.textContent);
    expect(helpTexts).toContain(NOMINAL_POWER_HELP_TEXT);
    // 6.7 uses the stored period: 29 is above 28 and is rejected.
    await fillForm(user, { days: '29' });
    await save(user);
    expect(errorOf(dialogField('days'))).toBe(
      'Error: Days per period must be a whole number from 1 to 28 (your billing period).'
    );
  });

  it('adds through the dialog and shows it in the list, Dashboard, stored snapshot and Edit form', async () => {
    const { user, storage, manual } = startApp();
    expect(screen.getByText(DEMO_LABEL)).toBeInTheDocument();
    await openAdd(user);
    await user.type(dialogField('name'), '  Rice cooker  ');
    await user.selectOptions(dialogField('category'), 'Kitchen');
    await user.type(dialogField('power'), '350');
    await user.type(dialogField('hours'), '2,5');
    await user.type(dialogField('description'), '  Family size  ');
    await save(user);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    manual.runAll();

    const stored = storedOf(storage);
    expect(stored.appliances).toHaveLength(4);
    const added = stored.appliances[3];
    if (added === undefined) throw new Error('no added appliance');
    // 1.4, 1.7: a generated id unlike every other id, trimmed texts, parsed numbers.
    expect(added.id).toMatch(ID_FORMAT);
    expect(DEMO_DATA.appliances.map((appliance) => appliance.id)).not.toContain(added.id);
    expect(added).toEqual({
      id: added.id,
      name: 'Rice cooker',
      category: 'Kitchen',
      powerWatts: 350,
      hoursPerDay: 2.5,
      daysPerPeriod: 30,
      quantity: 1,
      description: 'Family size',
    });
    // 26.10: the first Appliance change clears the demonstration flag, in memory and in storage.
    expect(stored.isDemoData).toBe(false);
    expect(screen.queryByText(DEMO_LABEL)).not.toBeInTheDocument();

    const expected = dataWith({ appliances: [...DEMO_DATA.appliances, added] });
    expect(listRows()).toEqual(expectedListRows(expected));
    // 350 W × 2,5 h × 30 d / 1000 = 26,25 kWh; × Rp1.500 = Rp39.375.
    expect(listRows()[3]?.slice(6)).toEqual(['26,25 kWh', 'Rp39.375']);

    await goTo('#/dashboard', 'Dashboard');
    expect(screen.queryByText(DEMO_LABEL)).not.toBeInTheDocument();
    const view = readDashboard();
    expect(view).toEqual(expectedDashboard(expected));
    expect(view.count).toBe('4');
    expect(view.energy).toBe('164,85 kWh');
    expect(view.ranking.map((row) => row[1])).toEqual(['AC', 'Rice cooker', 'Laptop', 'LED lamp']);
    expect(view.costChart.some((row) => /Rice cooker/.test(row[0] ?? ''))).toBe(true);
    expect(view.categories.map((row) => row[0])).toContain('Kitchen');

    // 1.7: the Edit form shows the stored values.
    await goTo('#/appliances', 'Appliances');
    await user.click(button('Edit Rice cooker'));
    expect(dialogField('name')).toHaveValue('Rice cooker');
    expect(dialogField('category')).toHaveValue('Kitchen');
    expect(dialogField('power')).toHaveValue('350');
    expect(dialogField('hours')).toHaveValue('2.5');
    expect(dialogField('days')).toHaveValue('30');
    expect(dialogField('quantity')).toHaveValue('1');
    expect(dialogField('description')).toHaveValue('Family size');
  });

  it('discards entered values on Cancel and on Escape and writes nothing (1.6)', async () => {
    const { user, storage, manual } = startApp({ data: WITH_SCENARIO });
    await openAdd(user);
    await fillForm(user, { name: 'Discarded', days: '12', quantity: '7' });
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await openAdd(user);
    expect(dialogField('name')).toHaveValue('');
    expect(dialogField('days')).toHaveValue('30');
    expect(dialogField('quantity')).toHaveValue('1');
    await fillForm(user, { name: 'Discarded too' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await openAdd(user);
    expect(dialogField('name')).toHaveValue('');
    await user.keyboard('{Escape}');
    storage.clearCalls();
    manual.runAll();
    expect(bodyRowCount()).toBe(3);
    expect(snapshotWriteCount(storage)).toBe(0);
  });

  interface InvalidCase {
    readonly label: string;
    readonly field: FieldKey;
    /** `null` leaves the field untouched (the category prompt). */
    readonly value: string | null;
    readonly message: string;
    readonly fix: string;
  }
  const AMBIGUOUS = (label: string): string =>
    `${label} is ambiguous. Enter the number without a thousands separator: 1500 for one thousand five hundred, or 1,5 for one and a half.`;
  const NOT_A_NUMBER = (label: string): string =>
    `${label} must be a number, for example 7,5 or 7.5.`;
  const CASES: readonly InvalidCase[] = [
    { label: 'empty name', field: 'name', value: '', message: 'Name is required.', fix: 'Fan' },
    {
      label: 'whitespace-only name',
      field: 'name',
      value: '  \u00a0\t ',
      message: 'Name is required.',
      fix: 'Fan',
    },
    {
      label: 'name of 101 characters',
      field: 'name',
      value: 'x'.repeat(101),
      message: 'Name can be at most 100 characters.',
      fix: 'x'.repeat(100),
    },
    {
      label: 'missing category',
      field: 'category',
      value: null,
      message: 'Choose a category.',
      fix: 'Kitchen',
    },
    {
      label: 'empty power',
      field: 'power',
      value: '',
      message: 'Power (W) is required.',
      fix: '50',
    },
    {
      label: 'power 0',
      field: 'power',
      value: '0',
      message: 'Power must be at least 0,1 W.',
      fix: '0,1',
    },
    {
      label: 'power above the maximum',
      field: 'power',
      value: '50001',
      message: 'Power can be at most 50.000 W.',
      fix: '50000',
    },
    {
      label: 'power with three decimals',
      field: 'power',
      value: '0,125',
      message: 'Power (W) can have at most 2 decimal places.',
      fix: '0,12',
    },
    {
      label: 'power typed as text',
      field: 'power',
      value: 'abc',
      message: NOT_A_NUMBER('Power (W)'),
      fix: '12.5',
    },
    {
      label: 'power with a thousands-style separator',
      field: 'power',
      value: '1,500',
      message: AMBIGUOUS('Power (W)'),
      fix: '1500',
    },
    {
      label: 'hours 0',
      field: 'hours',
      value: '0',
      message: 'Hours per day must be at least 0,01.',
      fix: '0,01',
    },
    {
      label: 'hours above 24',
      field: 'hours',
      value: '24,5',
      message: 'Hours per day can be at most 24.',
      fix: '24',
    },
    {
      label: 'hours with three decimals',
      field: 'hours',
      value: '0,125',
      message: 'Hours per day can have at most 2 decimal places.',
      fix: '7,25',
    },
    {
      label: 'hours typed as text',
      field: 'hours',
      value: '1e3',
      message: NOT_A_NUMBER('Hours per day'),
      fix: '3',
    },
    {
      label: 'days above the billing period',
      field: 'days',
      value: '31',
      message: 'Days per period must be a whole number from 1 to 30 (your billing period).',
      fix: '30',
    },
    {
      label: 'days 0',
      field: 'days',
      value: '0',
      message: 'Days per period must be a whole number from 1 to 30 (your billing period).',
      fix: '1',
    },
    {
      label: 'days with a decimal part',
      field: 'days',
      value: '2,5',
      message: 'Days per period must be a whole number.',
      fix: '2',
    },
    {
      label: 'quantity 0',
      field: 'quantity',
      value: '0',
      message: 'Quantity must be a whole number from 1 to 100.',
      fix: '1',
    },
    {
      label: 'quantity above 100',
      field: 'quantity',
      value: '101',
      message: 'Quantity must be a whole number from 1 to 100.',
      fix: '100',
    },
    {
      label: 'quantity with a decimal part',
      field: 'quantity',
      value: '1,5',
      message: 'Quantity must be a whole number.',
      fix: '2',
    },
    {
      label: 'empty quantity',
      field: 'quantity',
      value: '',
      message: 'Quantity is required.',
      fix: '3',
    },
    {
      label: 'description of 501 characters',
      field: 'description',
      value: 'd'.repeat(501),
      message: 'Description can be at most 500 characters.',
      fix: 'short',
    },
  ];

  it.each(CASES)(
    'rejects $label with the exact message, keeps the values, adds nothing, and clears the error on a valid change (6.12, 6.13)',
    async ({ field, value, message, fix }) => {
      const { user, storage, manual } = startApp({ data: WITH_SCENARIO });
      manual.runAll();
      storage.clearCalls();
      await openAdd(user);
      await fillForm(user, { [field]: value });
      await save(user);

      // 6.12: the form stays open, the message sits next to its field, nothing else is invalid.
      expect(screen.getByRole('dialog', { name: 'Add appliance' })).toBeInTheDocument();
      const control = dialogField(field);
      expect(errorOf(control)).toBe(`Error: ${message}`);
      expect(control).toHaveAttribute('aria-invalid', 'true');
      for (const other of Object.keys(FIELD_LABEL) as FieldKey[]) {
        if (other !== field) expect(dialogField(other)).not.toHaveAttribute('aria-invalid');
      }
      // Every other entered value is kept, and so is the invalid one (except the category prompt).
      for (const other of Object.keys(VALID_VALUES) as FieldKey[]) {
        if (other === field) continue;
        expect(dialogField(other)).toHaveValue(VALID_VALUES[other]);
      }
      if (value !== null) expect(control).toHaveValue(value);
      expect(bodyRowCount()).toBe(3);
      manual.runAll();
      expect(snapshotWriteCount(storage)).toBe(0);
      expect(await screen.findByText('1 field needs attention')).toBeInTheDocument();

      // 6.13: a valid change removes the error at once, without another submit.
      await setField(user, field, fix);
      expect(errorOf(control)).toBeNull();
      expect(control).not.toHaveAttribute('aria-invalid');
      expect(dialogField(field).getAttribute('aria-describedby') ?? '').not.toMatch(/-error/);
    }
  );

  it('re-validates only a field that shows an error, and keeps the error while the value is still invalid (6.13)', async () => {
    const { user } = startApp({ data: WITH_SCENARIO });
    await openAdd(user);
    await fillForm(user, { power: '0' });
    await save(user);
    expect(errorOf(dialogField('power'))).toBe('Error: Power must be at least 0,1 W.');
    // Still invalid: the message follows the new value.
    fireEvent.change(dialogField('power'), { target: { value: 'abc' } });
    expect(errorOf(dialogField('power'))).toBe(
      `Error: ${'Power (W) must be a number, for example 7,5 or 7.5.'}`
    );
    // A field without an error is not validated while typing.
    fireEvent.change(dialogField('hours'), { target: { value: '99' } });
    expect(errorOf(dialogField('hours'))).toBeNull();
    expect(dialogField('hours')).not.toHaveAttribute('aria-invalid');
  });

  it('reports every invalid field of an empty form at once, focuses the first, and announces the count once', async () => {
    const { user, storage, manual } = startApp({ data: WITH_SCENARIO });
    manual.runAll();
    storage.clearCalls();
    await openAdd(user);
    await save(user);
    expect(errorOf(dialogField('name'))).toBe('Error: Name is required.');
    expect(errorOf(dialogField('category'))).toBe('Error: Choose a category.');
    expect(errorOf(dialogField('power'))).toBe('Error: Power (W) is required.');
    expect(errorOf(dialogField('hours'))).toBe('Error: Hours per day is required.');
    expect(errorOf(dialogField('days'))).toBeNull();
    expect(errorOf(dialogField('quantity'))).toBeNull();
    expect(focused()).toBe(dialogField('name'));
    await settleAnnouncements();
    expect(announcementCount('live-assertive', '4 fields need attention')).toBe(1);
    manual.runAll();
    expect(snapshotWriteCount(storage)).toBe(0);
  });

  it('adds one appliance for a double click on Save and announces once (1.8)', async () => {
    const { user } = startApp({ data: WITH_SCENARIO });
    await openAdd(user);
    await fillForm(user);
    await user.dblClick(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Save appliance' })
    );
    expect(bodyRowCount()).toBe(4);
    expect(rowNames().filter((name) => name === 'Test fan')).toHaveLength(1);
    await settleAnnouncements();
    expect(announcementCount('live-polite', 'Appliance added.')).toBe(1);
  });

  it('adds from the empty Dashboard and the new appliance is listed and totalled', async () => {
    const { user } = startApp({ data: dataWith({ appliances: [] }), hash: '#/dashboard' });
    expect(readDashboard().count).toBe('0');
    await user.click(button('Add appliance'));
    await screen.findByRole('dialog', { name: 'Add appliance' });
    await fillForm(user, { name: 'Heater', category: 'Other', power: '1000', hours: '1' });
    await save(user);
    // 1000 W × 1 h × 30 d / 1000 = 30 kWh; × Rp1.500 = Rp45.000.
    expect(readDashboard()).toMatchObject({ count: '1', energy: '30,00 kWh', cost: 'Rp45.000' });
    await goTo('#/appliances', 'Appliances');
    expect(rowNames()).toEqual(['Heater']);
  });
});

// ---------- 2. edit ----------

describe('edit workflow (2.1–2.6)', () => {
  it('shows the new values on every page, keeps id, position and Overrides, and stores the update', async () => {
    const { user, storage, manual } = startApp({ data: WITH_SCENARIO });
    await user.click(button('Edit AC'));
    expect(dialogField('name')).toHaveValue('AC');
    expect(dialogField('category')).toHaveValue('Cooling');
    expect(dialogField('power')).toHaveValue('500');
    expect(dialogField('hours')).toHaveValue('8');
    expect(dialogField('days')).toHaveValue('30');
    expect(dialogField('quantity')).toHaveValue('1');
    expect(dialogField('description')).toHaveValue('');

    // An invalid submit changes nothing anywhere (2.5).
    fireEvent.change(dialogField('hours'), { target: { value: '25' } });
    await save(user);
    expect(errorOf(dialogField('hours'))).toBe('Error: Hours per day can be at most 24.');
    expect(dialogField('hours')).toHaveValue('25');
    expect(listRows()).toEqual(expectedListRows(WITH_SCENARIO));

    fireEvent.change(dialogField('hours'), { target: { value: '6' } });
    fireEvent.change(dialogField('quantity'), { target: { value: '2' } });
    fireEvent.change(dialogField('description'), { target: { value: ' Bedroom ' } });
    await save(user);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const edited: Appliance = {
      id: 'demo-ac',
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 6,
      daysPerPeriod: 30,
      quantity: 2,
      description: 'Bedroom',
    };
    const after = dataWith({
      appliances: [edited, ...DEMO_DATA.appliances.slice(1)],
      scenarios: [LESS_AC],
    });
    // 500 W × 6 h × 30 d × 2 / 1000 = 180 kWh; the list keeps the position of AC.
    expect(listRows()).toEqual(expectedListRows(after));
    expect(listRows()[0]?.slice(6)).toEqual(['180,00 kWh', 'Rp270.000']);
    expect(rowNames()).toEqual(['AC', 'Laptop', 'LED lamp']);

    await goTo('#/dashboard', 'Dashboard');
    expect(readDashboard()).toEqual(expectedDashboard(after));
    expect(readDashboard().energy).toBe('198,60 kWh');

    // 2.3: the Scenario keeps its Override (4 h) and applies it to the edited baseline (2 units).
    await goTo('#/scenarios', 'Scenarios');
    expectScenarioCard(after, LESS_AC);
    // 500 W × 4 h × 30 d × 2 / 1000 = 120 kWh, plus 15,6 and 3.
    expect(termValue(scenarioCard('Less AC'), ENERGY_CARD_TITLE)).toBe('138,60 kWh');

    // 2.3: the Simulator shows the new baseline, and no Override exists, so simulated equals baseline.
    await goTo('#/simulator', 'Simulator');
    const baselineEnergy = formattedText(formatEnergy(198.6));
    expect(termValue(simulatorCard('Estimated energy (kWh)'), BASELINE_TERM)).toBe(baselineEnergy);
    expect(termValue(simulatorCard('Estimated energy (kWh)'), SIMULATED_TERM)).toBe(baselineEnergy);
    expect(screen.getByLabelText<HTMLInputElement>('Hours per day: AC').value).toBe('6');
    expect(screen.getByLabelText<HTMLInputElement>('Quantity: AC').value).toBe('2');

    // 2.2, 2.6: same id, Scenarios untouched, in the stored snapshot.
    manual.runAll();
    const stored = storedOf(storage);
    expect(stored.appliances.map((appliance) => appliance.id)).toEqual([
      'demo-ac',
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(stored.appliances[0]).toEqual(edited);
    expect(stored.appliances.slice(1)).toEqual(DEMO_DATA.appliances.slice(1));
    expect(stored.scenarios).toEqual([LESS_AC]);
  });

  it('cancel and Escape leave everything unchanged and return focus to Edit (2.4)', async () => {
    const { user, storage, manual } = startApp({ data: WITH_SCENARIO });
    manual.runAll();
    storage.clearCalls();
    await user.click(button('Edit AC'));
    fireEvent.change(dialogField('hours'), { target: { value: '1' } });
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(focused()).toBe(button('Edit AC'));
    await user.click(button('Edit AC'));
    expect(dialogField('hours')).toHaveValue('8');
    fireEvent.change(dialogField('name'), { target: { value: 'Changed' } });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(focused()).toBe(button('Edit AC'));
    });
    expect(listRows()).toEqual(expectedListRows(WITH_SCENARIO));
    await goTo('#/dashboard', 'Dashboard');
    expect(readDashboard()).toEqual(expectedDashboard(WITH_SCENARIO));
    manual.runAll();
    expect(snapshotWriteCount(storage)).toBe(0);
  });
});

// ---------- 3. delete ----------

describe('delete workflow (3.1–3.7)', () => {
  const WITH_THREE = dataWith({ scenarios: [LESS_AC, MIXED, LAMP_ONLY] });

  it('names the scenario count, and cancel changes nothing (3.1, 3.4)', async () => {
    const { user, storage, manual } = startApp({ data: WITH_THREE });
    manual.runAll();
    storage.clearCalls();
    await user.click(button('Delete AC'));
    const dialog = screen.getByRole('dialog', { name: 'Delete appliance' });
    expect(dialog).toHaveTextContent('Delete AC? This cannot be undone.');
    expect(dialog).toHaveTextContent('It has overrides in 2 saved scenarios.');
    expect(dialog).toHaveTextContent('Those overrides will be removed.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(focused()).toBe(button('Delete AC'));
    await user.click(button('Delete LED lamp'));
    expect(screen.getByRole('dialog')).toHaveTextContent('It has overrides in 1 saved scenario.');
    await user.keyboard('{Escape}');
    await user.click(button('Delete Laptop'));
    expect(screen.getByRole('dialog')).toHaveTextContent('It has overrides in 1 saved scenario.');
    await user.keyboard('{Escape}');
    expect(listRows()).toEqual(expectedListRows(WITH_THREE));
    manual.runAll();
    expect(snapshotWriteCount(storage)).toBe(0);
  });

  it('removes only the appliance and its Overrides, in one stored write, and updates every page (3.2, 3.3, 3.5, 3.6)', async () => {
    const { user, storage, manual } = startApp({ data: WITH_THREE });
    await user.click(button('Delete AC'));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const remaining = DEMO_DATA.appliances.slice(1);
    const afterMixed: Scenario = {
      ...MIXED,
      applianceOverrides: { 'demo-laptop': { quantity: 2 } },
    };
    const afterLess: Scenario = { ...LESS_AC, applianceOverrides: {} };
    const after = dataWith({
      appliances: remaining,
      scenarios: [afterLess, afterMixed, LAMP_ONLY],
    });
    expect(listRows()).toEqual(expectedListRows(after));
    expect(rowNames()).toEqual(['Laptop', 'LED lamp']);

    // 3.5: the PRD example, deleting AC from the Demo_Data values.
    await goTo('#/dashboard', 'Dashboard');
    const view = readDashboard();
    expect(view).toEqual(expectedDashboard(after));
    expect(view.energy).toBe('18,60 kWh');
    expect(view.cost).toBe('Rp27.900');
    expect(view.count).toBe('2');
    expect(view.ranking[0]?.[1]).toBe('Laptop');
    // 3.6: gone from the ranking, the charts and the categories.
    expect(view.ranking.map((row) => row[1])).not.toContain('AC');
    expect(view.costChart.length).toBe(2);
    expect(view.costChart.some((row) => /\bAC\b/.test(row[0] ?? ''))).toBe(false);
    expect(view.categories.map((row) => row[0])).not.toContain('Cooling');

    // Every Scenario is kept, with the AC Override removed; values come from the remaining rows.
    await goTo('#/scenarios', 'Scenarios');
    for (const scenario of after.scenarios) expectScenarioCard(after, scenario);
    expect(screen.getAllByRole('article')).toHaveLength(3);

    await goTo('#/simulator', 'Simulator');
    expect(screen.queryByLabelText('Hours per day: AC')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Hours per day: Laptop')).toBeInTheDocument();

    manual.runAll();
    const stored = storedOf(storage);
    expect(stored.appliances).toEqual(remaining);
    expect(stored.scenarios).toEqual(after.scenarios);
    // 3.3: no snapshot ever written holds the removal without the Override removal, or the reverse.
    const hasOverrideFor = (snapshot: Stored): boolean =>
      snapshot.scenarios.some((scenario) => 'demo-ac' in scenario.applianceOverrides);
    const hasAppliance = (snapshot: Stored): boolean =>
      snapshot.appliances.some((appliance) => appliance.id === 'demo-ac');
    const writes = writtenSnapshots(storage);
    expect(writes.length).toBeGreaterThan(0);
    for (const snapshot of writes) expect(hasAppliance(snapshot)).toBe(hasOverrideFor(snapshot));
    expect(hasAppliance(stored)).toBe(false);
  });

  it('moves focus to the next row, then the previous row, then Add appliance (3.7)', async () => {
    const { user } = startApp({ data: dataWith({ appliances: DEMO_DATA.appliances.slice(0, 3) }) });
    const confirm = async (name: string): Promise<void> => {
      await user.click(button(`Delete ${name}`));
      await user.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
      );
    };
    await confirm('Laptop');
    await waitFor(() => {
      expect(focused()).toBe(button('Edit LED lamp'));
    });
    await confirm('LED lamp');
    await waitFor(() => {
      expect(focused()).toBe(button('Edit AC'));
    });
    await confirm('AC');
    await waitFor(() => {
      expect(focused()).toBe(button('Add appliance'));
    });
  });

  it('deleting the last appliance shows the empty states on every page, and adding again recovers', async () => {
    const lastOnly = dataWith({
      appliances: DEMO_DATA.appliances.slice(0, 1),
      scenarios: [LESS_AC],
    });
    const { user, storage, manual } = startApp({ data: lastOnly });
    await user.click(button('Delete AC'));
    expect(screen.getByRole('dialog')).toHaveTextContent('It has overrides in 1 saved scenario.');
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
    );
    // Appliances: the empty state, one Add control, no table (5.3).
    expect(screen.getByText(NO_APPLIANCES_MESSAGE)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add appliance' })).toHaveLength(1);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(focused()).toBe(button('Add appliance'));
    });

    await goTo('#/dashboard', 'Dashboard');
    expect(readDashboard()).toMatchObject({
      count: '0',
      energy: '0,00 kWh',
      cost: 'Rp0',
      ranking: [],
      categories: [],
      costChart: [],
    });
    expect(screen.getAllByText(NO_APPLIANCES_MESSAGE).length).toBeGreaterThan(0);
    expect(button('Add appliance')).toBeEnabled();

    await goTo('#/simulator', 'Simulator');
    expect(screen.getByText(NO_APPLIANCES_MESSAGE)).toBeInTheDocument();
    expect(button('Add appliance')).toBeEnabled();

    // The Scenario is kept without Overrides.
    await goTo('#/scenarios', 'Scenarios');
    expect(scenarioCard('Less AC')).toBeInTheDocument();
    manual.runAll();
    expect(storedOf(storage).appliances).toEqual([]);
    expect(storedOf(storage).scenarios).toEqual([{ ...LESS_AC, applianceOverrides: {} }]);

    // Adding from the Simulator's empty state works with the same form and shows on Appliances.
    await goTo('#/simulator', 'Simulator');
    await user.click(button('Add appliance'));
    await screen.findByRole('dialog', { name: 'Add appliance' });
    await fillForm(user, { name: 'Kettle', category: 'Kitchen', power: '2000', hours: '0,5' });
    await save(user);
    await goTo('#/appliances', 'Appliances');
    expect(rowNames()).toEqual(['Kettle']);
    // 2000 W × 0,5 h × 30 d / 1000 = 30 kWh.
    expect(listRows()[0]?.slice(6)).toEqual(['30,00 kWh', 'Rp45.000']);
  });
});

// ---------- 4. duplicate ----------

describe('duplicate workflow (4.1–4.6)', () => {
  const WITH_DESCRIPTION = dataWith({
    appliances: [{ ...DEMO_AC, description: 'Bedroom' }, ...DEMO_DATA.appliances.slice(1)],
    scenarios: [LESS_AC],
  });

  it('copies every field but id and name, places the copy after the source, and leaves Scenarios alone', async () => {
    const { user, storage, manual } = startApp({ data: WITH_DESCRIPTION });
    await user.click(button('Duplicate AC'));
    manual.runAll();

    const stored = storedOf(storage);
    const source = WITH_DESCRIPTION.appliances[0];
    const copy = stored.appliances[1];
    if (source === undefined || copy === undefined) throw new Error('appliances missing');
    expect(stored.appliances).toHaveLength(4);
    expect(copy).toEqual({ ...source, id: copy.id, name: 'AC (copy)' });
    expect(copy.id).toMatch(ID_FORMAT);
    expect(stored.appliances.map((appliance) => appliance.id)).toEqual([
      'demo-ac',
      copy.id,
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(stored.appliances[0]).toEqual(source);
    // 4.4: no Override for the copy anywhere; every stored Scenario is unchanged.
    expect(stored.scenarios).toEqual([LESS_AC]);
    expect(JSON.stringify(stored.scenarios)).not.toContain(copy.id);

    const after = dataWith({
      appliances: [source, copy, ...WITH_DESCRIPTION.appliances.slice(1)],
      scenarios: [LESS_AC],
    });
    expect(listRows()).toEqual(expectedListRows(after));
    expect(rowNames()).toEqual(['AC', 'AC (copy)', 'Laptop', 'LED lamp']);

    // 4.5: count +1, energy +120 kWh, cost +Rp180.000.
    await goTo('#/dashboard', 'Dashboard');
    const view = readDashboard();
    expect(view).toEqual(expectedDashboard(after));
    expect(view).toMatchObject({ count: '4', energy: '258,60 kWh', cost: 'Rp387.900' });

    // 4.4: the Scenario includes the copy at its baseline values and the AC Override only on the source.
    await goTo('#/scenarios', 'Scenarios');
    expectScenarioCard(after, LESS_AC);
    // 60 (AC with override) + 120 (copy) + 15,6 + 3.
    expect(termValue(scenarioCard('Less AC'), ENERGY_CARD_TITLE)).toBe('198,60 kWh');
    await goTo('#/simulator', 'Simulator');
    expect(screen.getByLabelText<HTMLInputElement>(`Hours per day: AC (copy)`).value).toBe('8');
  });

  it('keeps an absent description absent, names a copy of a copy, and shortens a 100-character name to 93 plus the suffix (4.1, 4.3)', async () => {
    const longName = 'n'.repeat(100);
    const data = dataWith({
      appliances: [DEMO_AC, { ...DEMO_LAPTOP, name: longName }],
    });
    const { user, storage, manual } = startApp({ data });
    await user.click(button('Duplicate AC'));
    await user.click(button('Duplicate AC (copy)'));
    await user.click(button(`Duplicate ${longName}`));
    manual.runAll();
    const stored = storedOf(storage);
    expect(stored.appliances.map((appliance) => appliance.name)).toEqual([
      'AC',
      'AC (copy)',
      'AC (copy) (copy)',
      longName,
      `${'n'.repeat(93)} (copy)`,
    ]);
    const ids = stored.appliances.map((appliance) => appliance.id);
    expect(new Set(ids).size).toBe(5);
    for (const appliance of stored.appliances.slice(1, 3)) {
      expect('description' in appliance).toBe(false);
    }
    expect(stored.appliances[4]?.name).toHaveLength(100);
    await settleAnnouncements();
    expect(announcementCount('live-polite', 'Appliance duplicated.')).toBe(3);
  });
});

describe('limit of 200 appliances (1.9, 4.6)', () => {
  it(
    'blocks add and duplicate at 200 with the message, and a delete frees a slot',
    async () => {
      const full = dataWith({ appliances: manyAppliances(200) });
      const { user, storage, manual } = startApp({ data: full });
      manual.runAll();
      storage.clearCalls();
      expect(screen.getByText(APPLIANCE_LIMIT_MESSAGE)).toBeInTheDocument();
      const add = button('Add appliance');
      expect(add).toBeDisabled();
      expect(add).toHaveAccessibleDescription(APPLIANCE_LIMIT_MESSAGE);
      const duplicates = screen.getAllByRole('button', { name: /^Duplicate / });
      expect(duplicates).toHaveLength(200);
      for (const duplicate of duplicates) expect(duplicate).toBeDisabled();
      await user.click(add);
      await user.click(duplicates[0] as HTMLElement);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(bodyRowCount()).toBe(200);
      manual.runAll();
      expect(snapshotWriteCount(storage)).toBe(0);

      // Deleting one frees a slot: the message goes and both controls work again.
      await user.click(button('Delete Device 5'));
      await user.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
      );
      expect(screen.queryByText(APPLIANCE_LIMIT_MESSAGE)).not.toBeInTheDocument();
      expect(button('Add appliance')).toBeEnabled();
      expect(button('Duplicate Device 0')).toBeEnabled();
      await user.click(button('Duplicate Device 0'));
      expect(bodyRowCount()).toBe(200);
      expect(screen.getByText(APPLIANCE_LIMIT_MESSAGE)).toBeInTheDocument();
      expect(button('Add appliance')).toBeDisabled();
      manual.runAll();
      expect(storedOf(storage).appliances).toHaveLength(200);
      await goTo('#/dashboard', 'Dashboard');
      expect(readDashboard().count).toBe('200');
    },
    HEAVY_TEST_TIMEOUT_MS
  );
});

// ---------- 5. reference values, list and labels ----------

describe('reference values and list content (5.1–5.6, 12.3, 26.9, 29.11)', () => {
  it('shows the PRD reference values on the list and the Dashboard with matching strings', async () => {
    const { user } = startApp();
    // 29.1–29.3 as displayed, with the tariff Rp1.500 per kWh.
    expect(listRows()).toEqual([
      ['AC', 'Cooling', '500', '8', '30', '1', '120,00 kWh', 'Rp180.000'],
      ['Laptop', 'Computing', '65', '8', '30', '1', '15,60 kWh', 'Rp23.400'],
      ['LED lamp', 'Lighting', '10', '10', '30', '1', '3,00 kWh', 'Rp4.500'],
    ]);
    expect(listRows()).toEqual(expectedListRows(DEMO_DATA));
    // 5.2: the estimate label is on the column headings.
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: /Estimated energy/ })).toBeVisible();
    expect(within(table).getByRole('columnheader', { name: /Estimated cost/ })).toBeVisible();
    // 5.4: the formula reveal is reached with the keyboard and shows both formulas.
    const summary = screen.getByText('How these estimates are calculated');
    const details = summary.closest('details');
    expect(details).not.toHaveAttribute('open');
    // A native summary is focusable. jsdom does not toggle a details element on Enter or Space
    // (browsers do, natively), so the toggle itself is done with a click.
    summary.focus();
    expect(document.activeElement).toBe(summary);
    expect(summary.tagName).toBe('SUMMARY');
    await user.click(summary);
    expect(details).toHaveAttribute('open');
    expect(screen.getByText(/Energy \(kWh\) = \(Power \(W\)/)).toBeVisible();
    expect(screen.getByText(/Estimated cost = Energy \(kWh\) × Tariff per kWh/)).toBeVisible();

    // 29.11 and 5.6: Dashboard values, and the same energy string per appliance as the list.
    const listed = listRows();
    await goTo('#/dashboard', 'Dashboard');
    const view = readDashboard();
    expect(view).toMatchObject({ count: '3', energy: '138,60 kWh', cost: 'Rp207.900' });
    expect(view.ranking.map((row) => row[1])).toEqual(['AC', 'Laptop', 'LED lamp']);
    expect(view.categories.slice(0, 3).map((row) => row.slice(0, 2))).toEqual([
      ['Cooling', '120,00 kWh'],
      ['Computing', '15,60 kWh'],
      ['Lighting', '3,00 kWh'],
    ]);
    for (const row of view.ranking) {
      const listedRow = listed.find((candidate) => candidate[0] === row[1]);
      expect(listedRow?.[6]).toBe(row[2]);
      expect(listedRow?.[7]).toBe(row[3]);
    }
  });

  it('keeps the demonstration label after a cancelled or invalid change and removes it after every appliance change (26.9, 26.10)', async () => {
    const { user, storage, manual } = startApp({ hash: '#/dashboard' });
    manual.runAll();
    expect(screen.getByText(DEMO_LABEL)).toBeInTheDocument();
    expect(storedOf(storage).isDemoData).toBe(true);
    await goTo('#/appliances', 'Appliances');
    expect(screen.getByText(DEMO_LABEL)).toBeInTheDocument();
    await user.click(button('Edit AC'));
    await user.keyboard('{Escape}');
    await user.click(button('Edit AC'));
    fireEvent.change(dialogField('hours'), { target: { value: '0' } });
    await save(user);
    await user.keyboard('{Escape}');
    expect(screen.getByText(DEMO_LABEL)).toBeInTheDocument();
    manual.runAll();
    expect(storedOf(storage).isDemoData).toBe(true);
  });

  it.each([
    [
      'an edit',
      async (user: User) => {
        await user.click(button('Edit AC'));
        fireEvent.change(dialogField('hours'), { target: { value: '7' } });
        await save(user);
      },
    ],
    [
      'a duplication',
      async (user: User) => {
        await user.click(button('Duplicate AC'));
      },
    ],
    [
      'a deletion',
      async (user: User) => {
        await user.click(button('Delete AC'));
        await user.click(
          within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
        );
      },
    ],
  ])(
    'removes the demonstration label from both pages after %s and stores the flag as false',
    async (_name, act) => {
      const { user, storage, manual } = startApp();
      expect(screen.getByText(DEMO_LABEL)).toBeInTheDocument();
      await act(user);
      expect(screen.queryByText(DEMO_LABEL)).not.toBeInTheDocument();
      await goTo('#/dashboard', 'Dashboard');
      expect(screen.queryByText(DEMO_LABEL)).not.toBeInTheDocument();
      manual.runAll();
      expect(storedOf(storage).isDemoData).toBe(false);
    }
  );
});

// ---------- 6. keyboard, focus, announcements ----------

describe('keyboard-only use, focus and announcements (33.x)', () => {
  it('adds, edits, duplicates and deletes with the keyboard, never losing focus to the body, announcing once each', async () => {
    const { user, storage, manual } = startApp({ data: WITH_SCENARIO });

    // Add: Enter on the control, Tab through the fields, Enter on Save.
    button('Add appliance').focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog', { name: 'Add appliance' });
    expect(focused()).toBe(dialogField('name'));
    await user.keyboard('Fan');
    await user.tab();
    expect(focused()).toBe(dialogField('category'));
    // jsdom has no native select type-ahead; the choice itself is made with the select API.
    await user.selectOptions(dialogField('category'), 'Cooling');
    await user.tab();
    await user.keyboard('50');
    await user.tab();
    await user.keyboard('4');
    await user.tab();
    expect(focused()).toBe(dialogField('days'));
    await user.tab();
    expect(focused()).toBe(dialogField('quantity'));
    await user.tab();
    expect(focused()).toBe(dialogField('description'));
    await user.tab();
    expect(focused()).toBe(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' })
    );
    await user.tab();
    expect(focused()).toBe(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Save appliance' })
    );
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowNames()).toEqual(['AC', 'Laptop', 'LED lamp', 'Fan']);
    await waitFor(() => {
      expect(focused()).toBe(button('Add appliance'));
    });

    // Edit: Enter on Edit, replace the hours with the keyboard, Enter on Save changes.
    button('Edit Fan').focus();
    await user.keyboard('{Enter}');
    const hours = dialogField('hours');
    hours.focus();
    await user.keyboard('{Control>}a{/Control}{Backspace}2');
    expect(hours).toHaveValue('2');
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(listRows()[3]?.slice(0, 6)).toEqual(['Fan', 'Cooling', '50', '2', '30', '1']);
    await waitFor(() => {
      expect(focused()).toBe(button('Edit Fan'));
    });

    // Duplicate: Enter on the control; focus stays on it.
    button('Duplicate Fan').focus();
    await user.keyboard('{Enter}');
    expect(rowNames()).toEqual(['AC', 'Laptop', 'LED lamp', 'Fan', 'Fan (copy)']);
    expect(focused()).toBe(button('Duplicate Fan'));

    // Delete: Enter on Delete, focus starts on Cancel, Tab to the confirm control, Enter.
    button('Delete Fan (copy)').focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Delete appliance' });
    expect(focused()).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.tab();
    expect(focused()).toBe(within(dialog).getByRole('button', { name: 'Delete appliance' }));
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowNames()).toEqual(['AC', 'Laptop', 'LED lamp', 'Fan']);
    await waitFor(() => {
      expect(focused()).toBe(button('Edit Fan'));
    });

    // Each success is announced once.
    await settleAnnouncements();
    for (const message of [
      'Appliance added.',
      'Appliance updated.',
      'Appliance duplicated.',
      'Appliance deleted.',
    ]) {
      expect(announcementCount('live-polite', message)).toBe(1);
    }
    manual.runAll();
    expect(storedOf(storage).appliances.map((appliance) => appliance.name)).toEqual([
      'AC',
      'Laptop',
      'LED lamp',
      'Fan',
    ]);
  });
});

// ---------- 7. persistence ----------

describe('persistence and reload (20.1–20.3, 20.5, 21.11)', () => {
  it('shows the same appliances after a reload from the stored snapshot following add, edit, duplicate and delete', async () => {
    const first = startApp();
    const { user, storage, manual } = first;
    await openAdd(user);
    await fillForm(user, { name: 'Fan', category: 'Cooling', power: '50', hours: '4' });
    await save(user);
    await user.click(button('Edit Laptop'));
    fireEvent.change(dialogField('hours'), { target: { value: '4' } });
    await save(user);
    await user.click(button('Duplicate LED lamp'));
    await user.click(button('Delete AC'));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
    );
    const before = listRows();
    expect(before.map((row) => row[0])).toEqual(['Laptop', 'LED lamp', 'LED lamp (copy)', 'Fan']);
    manual.runAll();
    const stored = storedOf(storage);
    expect(stored.isDemoData).toBe(false);
    expect(stored.appliances.map((appliance) => appliance.name)).toEqual(
      before.map((row) => row[0])
    );
    const expected = dataWith({ appliances: stored.appliances });
    expect(before).toEqual(expectedListRows(expected));
    first.unmount();

    // A new application instance over the same storage.
    const second = startApp({ storage });
    expect(listRows()).toEqual(before);
    expect(screen.queryByText(DEMO_LABEL)).not.toBeInTheDocument();
    await goTo('#/dashboard', 'Dashboard');
    expect(readDashboard()).toEqual(expectedDashboard(expected));
    second.manual.runAll();
    expect(storedOf(storage).appliances).toEqual(stored.appliances);
  });

  it('keeps the change in memory and shows the 20.5 warning when the write fails, without touching the stored snapshot', async () => {
    const raw = rawSnapshotOf(WITH_SCENARIO);
    const storage = createThrowingStorage(null, { [SNAPSHOT_STORAGE_KEY]: raw });
    const manual = createManualTimers();
    renderApp({ storage, timers: manual.timers, hash: '#/appliances' });
    const user = userEvent.setup();
    storage.failOn = { methods: ['setItem'] };
    await openAdd(user);
    await fillForm(user);
    await save(user);
    manual.runAll();
    await waitFor(() => {
      expect(bannerContaining(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();
    });
    expect(rowNames()).toEqual(['AC', 'Laptop', 'LED lamp', 'Test fan']);
    expect(storage.peek(SNAPSHOT_STORAGE_KEY)).toBe(raw);
    await goTo('#/dashboard', 'Dashboard');
    expect(readDashboard().count).toBe('4');
    expect(bannerContaining(PERSISTENCE_WARNING_MESSAGE)).toBeInTheDocument();
    await settleAnnouncements();
    expect(announcementCount('live-assertive', PERSISTENCE_WARNING_MESSAGE)).toBe(1);
  });

  it('keeps appliance changes in memory and writes nothing in a Session_Lock (21.11)', async () => {
    const storage = lockedStorage();
    const manual = createManualTimers();
    renderApp({ storage, timers: manual.timers, hash: '#/appliances' });
    const user = userEvent.setup();
    await user.click(button('Load Demo Data'));
    await goTo('#/appliances', 'Appliances');
    storage.clearCalls();
    await openAdd(user);
    await fillForm(user);
    await save(user);
    await user.click(button('Duplicate AC'));
    await user.click(button('Delete Laptop'));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete appliance' })
    );
    manual.runAll();
    expect(rowNames()).toEqual(['AC', 'AC (copy)', 'LED lamp', 'Test fan']);
    expect(storage.callsOf('setItem')).toHaveLength(0);
    expect(storage.callsOf('removeItem')).toHaveLength(0);
  });
});
