/**
 * Task 27.1: the Scenarios page, its dialogs and the Comparison view rendered with the real
 * provider, reducer, services and Formatter. This file is page-level proof for 27.1 only; the full
 * Scenario and comparison suite (Task 27.2, `scenarios-comparison.test.tsx`) adds the remaining
 * flows (recalculation after Appliance edits within the render, 19.5, the router-level flows and
 * the complete 17.x / 18.x matrix).
 *
 * Expected numbers are worked out from the demo data (Baseline 138,60 kWh, Rp207.900, tariff 1.500)
 * and the display strings of the Simulator are read from the Simulator page itself for 18.5.
 */
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  SCENARIO_LIMIT_MESSAGE,
  useScenarioService,
  useScenarios,
  useWorkingScenario,
} from '@/app/hooks';
import { useUnsavedChanges } from '@/app/unsaved-changes';
import { NOT_APPLICABLE_TEXT, formatScenarioDate } from '@/domain/formatting/format';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { validateScenarioMetaDraft } from '@/domain/validation';
import { ScenariosPage } from '@/pages/scenarios-page';
import {
  COMPARISON_TABLE_CAPTION,
  NO_SCENARIOS_MESSAGE,
  NO_SCENARIOS_TO_COMPARE_MESSAGE,
  SCENARIO_CREATED_MESSAGE,
  SCENARIO_DELETED_MESSAGE,
  SCENARIO_RENAMED_MESSAGE,
  SELECT_SCENARIO_PROMPT,
  addedToComparisonMessage,
  removedFromComparisonMessage,
} from '@/pages/scenarios-messages';
import { SimulatorPage } from '@/pages/simulator-page';
import { FIXED_NOW, fixedClock, sequentialIds } from '../support/app-harness';
import { renderWithProviders } from '../support/render-with-providers';

let consoleSpies: MockInstance[] = [];
beforeEach(() => {
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined)
  );
});
afterEach(() => {
  const calls = consoleSpies.flatMap((spy) => spy.mock.calls);
  consoleSpies.forEach((spy) => {
    spy.mockRestore();
  });
  window.location.hash = '';
  expect(calls).toEqual([]);
});

const OLD: Scenario = {
  id: 'scn-old',
  name: 'Old plan',
  description: 'AC four hours',
  applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
  createdAt: '2025-01-01T00:00:00.000Z',
};
const NEW: Scenario = {
  id: 'scn-new',
  name: 'New plan',
  description: '',
  applianceOverrides: { 'demo-ac': { quantity: 2 } },
  createdAt: '2025-06-01T12:30:00.000Z',
};
const THIRD: Scenario = {
  id: 'scn-third',
  name: 'No AC',
  description: 'AC off',
  applianceOverrides: { 'demo-ac': { isExcluded: true } },
  createdAt: '2025-03-01T08:05:00.000Z',
};

const dataWith = (
  scenarios: readonly Scenario[],
  rest: Partial<PersistedData> = {}
): PersistedData => ({
  ...DEMO_DATA,
  scenarios,
  ...rest,
});

interface Snapshot {
  scenarios: ReturnType<typeof useScenarios>;
  working: ReturnType<typeof useWorkingScenario>;
  hasUnsavedChanges: () => boolean;
}

function Probe({ onSnapshot }: { onSnapshot: (snapshot: Snapshot) => void }) {
  const scenarios = useScenarios();
  const working = useWorkingScenario();
  const unsaved = useUnsavedChanges();
  useEffect(() => {
    onSnapshot({ scenarios, working, hasUnsavedChanges: () => unsaved.hasUnsavedChanges() });
  });
  return null;
}

function setup(data: PersistedData) {
  const snapshot: { current: Snapshot | null } = { current: null };
  const deps = { newId: sequentialIds(), now: fixedClock };
  const rendered = renderWithProviders(
    <>
      <ScenariosPage deps={deps} />
      <Probe
        onSnapshot={(next) => {
          snapshot.current = next;
        }}
      />
    </>,
    { data, ...deps }
  );
  const state = (): Snapshot => {
    if (snapshot.current === null) throw new Error('probe did not render');
    return snapshot.current;
  };
  return { ...rendered, state, user: userEvent.setup() };
}

const card = (name: string): HTMLElement => screen.getByRole('article', { name });
const cardNames = (): string[] =>
  screen
    .getAllByRole('article')
    .map((article) => within(article).getByRole('heading').textContent ?? '');
const table = (): HTMLElement => screen.getByRole('table', { name: COMPARISON_TABLE_CAPTION });
const columnNames = (): string[] =>
  within(table())
    .getAllByRole('columnheader')
    .map((header) => header.textContent ?? '');
/** Cell texts of the data rows of one quantity block: 0 = energy, 1 = cost. Row order: total, difference, percentage, change. */
const blockCells = (block: 0 | 1): string[][] => {
  const body = table().querySelectorAll('tbody')[block];
  if (body === undefined) throw new Error('no table body');
  return Array.from(body.querySelectorAll('tr'))
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent ?? ''));
};
const localDate = (iso: string): string => {
  const date = new Date(iso);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

describe('page structure and list', () => {
  it('has one h1 "Scenarios", the document title and h2 sections', () => {
    setup(dataWith([OLD]));
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Scenarios' })).toBeVisible();
    expect(document.title).toBe('Scenarios — PlugWise');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Saved scenarios',
      'Compare scenarios',
    ]);
  });

  it('lists Scenarios newest first without changing the stored order (DP-8)', () => {
    const { state } = setup(dataWith([OLD, THIRD, NEW]));
    expect(cardNames()).toEqual(['New plan', 'No AC', 'Old plan']);
    expect(state().scenarios.map((scenario) => scenario.id)).toEqual([
      'scn-old',
      'scn-third',
      'scn-new',
    ]);
  });

  it('breaks equal creation times by id ascending (DP-8)', () => {
    const at = '2025-04-01T00:00:00.000Z';
    setup(
      dataWith([
        { ...OLD, id: 'tie-b', name: 'Tie B', createdAt: at },
        { ...OLD, id: 'tie-a', name: 'Tie A', createdAt: at },
        { ...OLD, id: 'tie-c', name: 'Tie C', createdAt: '2025-05-01T00:00:00.000Z' },
      ])
    );
    expect(cardNames()).toEqual(['Tie C', 'Tie A', 'Tie B']);
  });

  it('shows name, description, local creation date and the simulated totals on each card (17.7)', () => {
    setup(dataWith([OLD, NEW]));
    const old = within(card('Old plan'));
    expect(old.getByText('AC four hours')).toBeVisible();
    const time = old.getByText(localDate(OLD.createdAt));
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', OLD.createdAt);
    expect(time.textContent).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(time.textContent).toBe(formatScenarioDate(OLD.createdAt));
    expect(old.getByText('78,60 kWh')).toBeVisible();
    expect(old.getByText('Rp117.900')).toBeVisible();
    expect(old.getByText('60,00 kWh')).toBeVisible();
    expect(old.getByText('Rp90.000')).toBeVisible();
    expect(old.getAllByText('Estimated savings')).toHaveLength(2);

    const added = within(card('New plan'));
    expect(added.getByText('258,60 kWh')).toBeVisible();
    expect(added.getByText('Rp387.900')).toBeVisible();
    expect(added.getAllByText('Estimated increase')).toHaveLength(2);
    expect(added.queryByText(/Estimated savings/)).toBeNull();
  });

  it('ignores an Override for an Appliance that does not exist (19.3)', () => {
    setup(
      dataWith([
        { ...OLD, applianceOverrides: { 'demo-ac': { hoursPerDay: 4 }, ghost: { quantity: 9 } } },
      ])
    );
    expect(within(card('Old plan')).getByText('78,60 kWh')).toBeVisible();
  });

  it('shows the empty states with a create control each (17.8, 18.9)', () => {
    setup(dataWith([]));
    expect(screen.getByText(NO_SCENARIOS_MESSAGE)).toBeVisible();
    expect(screen.getByText(NO_SCENARIOS_TO_COMPARE_MESSAGE)).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Create scenario' })).toHaveLength(2);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('Open in Simulator (15.9, 15.17, DP-12)', () => {
  it('links the Working_Scenario through the service, strips orphan Overrides and points to #/simulator', async () => {
    const orphan: Scenario = {
      ...OLD,
      applianceOverrides: { 'demo-ac': { hoursPerDay: 4 }, ghost: { quantity: 9 } },
    };
    const { state, user } = setup(dataWith([orphan, NEW]));
    const link = within(card('Old plan')).getByRole('link', {
      name: 'Open in Simulator: Old plan',
    });
    expect(link).toHaveAttribute('href', '#/simulator');
    await user.click(link);
    expect(state().working.sourceScenarioId).toBe('scn-old');
    expect(state().working.overrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
    expect(state().working.invalidInputs).toEqual({});
    expect(window.location.hash).toBe('#/simulator');
    expect(state().scenarios[0]).toBe(orphan);
  });
});

describe('Create scenario (17.1, 17.2, 17.9, 17.13)', () => {
  it('keeps the dialog open with the field error, then creates the Scenario', async () => {
    const { state, user } = setup(dataWith([OLD, NEW]));
    await user.click(screen.getByRole('button', { name: 'Create scenario' }));
    const dialog = screen.getByRole('dialog', { name: 'Create scenario' });
    const nameInput = within(dialog).getByLabelText(/Scenario name/);
    expect(nameInput).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Create scenario' }));
    const expected = validateScenarioMetaDraft({ name: '', description: '' });
    expect(expected.isValid).toBe(false);
    expect(dialog).toHaveTextContent(expected.errors.name ?? 'missing');
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(nameInput).toHaveFocus();
    expect(state().scenarios).toHaveLength(2);
    expect(await screen.findByText('1 field needs attention')).toBeInTheDocument();

    await user.type(nameInput, '  Weekend  ');
    await user.type(within(dialog).getByLabelText(/Description/), 'Low use');
    await user.click(within(dialog).getByRole('button', { name: 'Create scenario' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toHaveLength(3);
    expect(state().scenarios[2]).toEqual({
      id: 'id-1',
      name: 'Weekend',
      description: 'Low use',
      applianceOverrides: {},
      createdAt: FIXED_NOW,
    });
    expect(await screen.findByText(SCENARIO_CREATED_MESSAGE)).toBeVisible();
    expect(cardNames()).toEqual(['New plan', 'Weekend', 'Old plan']);
  });

  it('rejects a name of 101 characters and accepts 100', async () => {
    const { state, user } = setup(dataWith([]));
    await user.click(screen.getAllByRole('button', { name: 'Create scenario' })[0] as HTMLElement);
    const dialog = screen.getByRole('dialog', { name: 'Create scenario' });
    await user.click(within(dialog).getByLabelText(/Scenario name/));
    await user.paste('x'.repeat(101));
    await user.click(within(dialog).getByRole('button', { name: 'Create scenario' }));
    expect(within(dialog).getByLabelText(/Scenario name/)).toHaveAttribute('aria-invalid', 'true');
    expect(state().scenarios).toHaveLength(0);
    await user.clear(within(dialog).getByLabelText(/Scenario name/));
    await user.paste('x'.repeat(100));
    await user.click(within(dialog).getByRole('button', { name: 'Create scenario' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toHaveLength(1);
  });

  it('shows the limit message and disables creating at 50 Scenarios (17.13)', () => {
    const full: Scenario[] = Array.from({ length: 50 }, (_, index) => ({
      ...OLD,
      id: `full-${String(index).padStart(2, '0')}`,
      name: `Scenario ${index}`,
    }));
    setup(dataWith(full));
    expect(screen.getByText(SCENARIO_LIMIT_MESSAGE)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create scenario' })).toBeDisabled();
    expect(screen.getAllByRole('article')).toHaveLength(50);
  });

  it('cancels with Escape, returns focus to the opener and leaves the data unchanged', async () => {
    const { state, user } = setup(dataWith([OLD]));
    const opener = screen.getByRole('button', { name: 'Create scenario' });
    await user.click(opener);
    expect(screen.getByRole('dialog', { name: 'Create scenario' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
    expect(state().scenarios).toEqual([OLD]);
  });

  it('registers an Unsaved_Change only while the dialog holds typed text (6.5)', async () => {
    const { state, user } = setup(dataWith([OLD]));
    expect(state().hasUnsavedChanges()).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Create scenario' }));
    expect(state().hasUnsavedChanges()).toBe(false);
    await user.type(screen.getByLabelText(/Scenario name/), 'Draft');
    expect(state().hasUnsavedChanges()).toBe(true);
    await user.clear(screen.getByLabelText(/Scenario name/));
    expect(state().hasUnsavedChanges()).toBe(false);
    await user.type(screen.getByLabelText(/Scenario name/), 'Draft');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(state().hasUnsavedChanges()).toBe(false);
  });
});

describe('Rename scenario (17.4, 17.9)', () => {
  it('prefills the name, keeps the dialog open on an error and changes only the name', async () => {
    const { state, user } = setup(dataWith([OLD, NEW]));
    await user.click(screen.getByRole('button', { name: 'Rename Old plan' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename scenario' });
    const nameInput = within(dialog).getByLabelText(/Scenario name/);
    expect(nameInput).toHaveValue('Old plan');
    expect(state().hasUnsavedChanges()).toBe(false);

    await user.clear(nameInput);
    expect(state().hasUnsavedChanges()).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: 'Rename scenario' }));
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(state().scenarios[0]).toBe(OLD);

    await user.type(nameInput, 'Renamed');
    await user.click(within(dialog).getByRole('button', { name: 'Rename scenario' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios[0]).toEqual({ ...OLD, name: 'Renamed' });
    expect(state().hasUnsavedChanges()).toBe(false);
    expect(await screen.findByText(SCENARIO_RENAMED_MESSAGE)).toBeVisible();
    expect(cardNames()).toEqual(['New plan', 'Renamed']);
  });
});

describe('Delete scenario (17.5, 17.6, 17.11)', () => {
  it('names the Scenario, focuses Cancel, and Cancel changes nothing', async () => {
    const { state, user } = setup(dataWith([OLD, NEW]));
    const trigger = screen.getByRole('button', { name: 'Delete Old plan' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Delete scenario' });
    expect(dialog).toHaveTextContent('Old plan');
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toEqual([OLD, NEW]);
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it('removes only the confirmed Scenario and leaves the Baseline unchanged', async () => {
    const { state, user } = setup(dataWith([OLD, NEW]));
    await user.click(screen.getByRole('button', { name: 'Delete Old plan' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Delete scenario' })).getByRole('button', {
        name: 'Delete scenario',
      })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toEqual([NEW]);
    expect(await screen.findByText(SCENARIO_DELETED_MESSAGE)).toBeVisible();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create scenario' })).toHaveFocus();
    });
  });
});

describe('Comparison view (18.1–18.9)', () => {
  it('asks to select a Scenario and shows no differences until one is selected (18.6)', () => {
    setup(dataWith([OLD, NEW, THIRD]));
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows the Baseline first and three selected Scenarios in selection order (18.1, 18.2)', async () => {
    const { user } = setup(dataWith([OLD, NEW, THIRD]));
    await user.click(screen.getByRole('checkbox', { name: 'Compare No AC' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    expect(screen.queryByText(SELECT_SCENARIO_PROMPT)).toBeNull();
    expect(columnNames().map((text) => text.split('Created')[0])).toEqual([
      'Baseline',
      'No AC',
      'Old plan',
      'New plan',
    ]);
    expect(columnNames()[1]).toContain(localDate(THIRD.createdAt));
    const [energy, cost] = [blockCells(0), blockCells(1)];
    expect(energy[0]).toEqual(['138,60 kWh', '18,60 kWh', '78,60 kWh', '258,60 kWh']);
    expect(cost[0]).toEqual(['Rp207.900', 'Rp27.900', 'Rp117.900', 'Rp387.900']);
    expect(await screen.findByText(addedToComparisonMessage('New plan'))).toBeVisible();
  });

  it('shows the difference, percentage and change strings with direction names (18.3, 18.4)', async () => {
    const { user } = setup(dataWith([OLD, NEW]));
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    const energy = blockCells(0);
    expect(energy[1]?.slice(1)).toEqual(['-60,00 kWh', '120,00 kWh']);
    expect(energy[2]?.slice(1)).toEqual(['-43,3%', '+86,6%']);
    expect(energy[3]?.[1]).toContain('Estimated savings');
    expect(energy[3]?.[2]).toContain('Estimated increase');
    const images = within(table())
      .getAllByRole('img')
      .map((image) => image.getAttribute('aria-label'));
    expect(images).toEqual(['Decrease', 'Increase', 'Decrease', 'Increase']);
  });

  it('deselecting removes one column and keeps the others in place (18.7)', async () => {
    const { user } = setup(dataWith([OLD, NEW, THIRD]));
    for (const name of ['Old plan', 'New plan', 'No AC']) {
      await user.click(screen.getByRole('checkbox', { name: `Compare ${name}` }));
    }
    const before = blockCells(0)[0];
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    expect(columnNames().map((text) => text.split('Created')[0])).toEqual([
      'Baseline',
      'Old plan',
      'No AC',
    ]);
    expect(blockCells(0)[0]).toEqual([before?.[0], before?.[1], before?.[3]]);
    expect(await screen.findByText(removedFromComparisonMessage('New plan'))).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    expect(columnNames().map((text) => text.split('Created')[0])).toEqual([
      'Baseline',
      'Old plan',
      'No AC',
      'New plan',
    ]);
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare No AC' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
  });

  it('drops a deleted Scenario from the selection and keeps the rest (17.6, 18.8)', async () => {
    const { user } = setup(dataWith([OLD, NEW, THIRD]));
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    await user.click(screen.getByRole('button', { name: 'Delete Old plan' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Delete scenario' })).getByRole('button', {
        name: 'Delete scenario',
      })
    );
    expect(columnNames().map((text) => text.split('Created')[0])).toEqual(['Baseline', 'New plan']);
    // The same id would not come back selected: a Scenario created later starts unselected.
    expect(screen.getByRole('checkbox', { name: 'Compare New plan' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Compare No AC' })).not.toBeChecked();
  });

  it('shows the Not_Applicable_Indicator for a zero Baseline (18.4)', async () => {
    const { user } = setup(dataWith([{ ...OLD, applianceOverrides: {} }], { appliances: [] }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    const [energy, cost] = [blockCells(0), blockCells(1)];
    expect(energy[2]?.[1]).toBe(NOT_APPLICABLE_TEXT);
    expect(cost[2]?.[1]).toBe(NOT_APPLICABLE_TEXT);
    expect(energy[0]?.[0]).toBe('0,00 kWh');
  });

  it('scrolls the table inside a focusable named region (34.5)', async () => {
    const { user } = setup(dataWith([OLD]));
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    const region = screen.getByRole('region', { name: 'Scenario comparison' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(within(region).getByRole('table')).toBeVisible();
  });

  it('uses the same display strings as the Simulator for the same data (18.5)', async () => {
    const data = dataWith([OLD, NEW]);
    const simulatorCells: Record<string, { energy: string[]; cost: string[] }> = {};
    for (const scenario of [OLD, NEW]) {
      const deps = { newId: sequentialIds(), now: fixedClock };
      const simulator = renderWithProviders(
        <>
          <SimulatorPage deps={deps} />
          <OpenProbe id={scenario.id} />
        </>,
        { data, ...deps }
      );
      const read = (title: string): string[] =>
        Array.from(screen.getByRole('region', { name: title }).querySelectorAll('dd')).map(
          (cell) => cell.textContent ?? ''
        );
      await waitFor(() => {
        expect(read('Estimated energy (kWh)')).toHaveLength(5);
      });
      simulatorCells[scenario.id] = {
        energy: read('Estimated energy (kWh)'),
        cost: read('Estimated cost'),
      };
      simulator.unmount();
    }
    const { user } = setup(data);
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Compare New plan' }));
    const [energy, cost] = [blockCells(0), blockCells(1)];
    [OLD, NEW].forEach((scenario, column) => {
      const expected = simulatorCells[scenario.id];
      // Simulator rows: Baseline, Simulated, Difference, Percentage, Change in estimate.
      expect(energy.map((row) => row[column + 1])).toEqual(expected?.energy.slice(1));
      expect(cost.map((row) => row[column + 1])).toEqual(expected?.cost.slice(1));
    });
    expect(energy[0]?.[0]).toBe(simulatorCells['scn-old']?.energy[0]);
    expect(cost[0]?.[0]).toBe(simulatorCells['scn-old']?.cost[0]);
  });

  it('does not keep the selection when the page is left and shown again (DP-29)', async () => {
    const { user, rerender } = setup(dataWith([OLD, NEW]));
    await user.click(screen.getByRole('checkbox', { name: 'Compare Old plan' }));
    expect(screen.getByRole('table')).toBeVisible();
    rerender(<div />);
    rerender(<ScenariosPage />);
    expect(screen.getByRole('checkbox', { name: 'Compare Old plan' })).not.toBeChecked();
    expect(screen.getByText(SELECT_SCENARIO_PROMPT)).toBeVisible();
  });
});

/** Opens a saved Scenario in the Working_Scenario once, as the "Open in Simulator" control does. */
function OpenProbe({ id }: { id: string }) {
  const { openInSimulator } = useScenarioService();
  useEffect(() => {
    openInSimulator(id);
  }, [id, openInSimulator]);
  return null;
}
