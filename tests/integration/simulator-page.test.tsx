/**
 * Task 26.1: the Simulator page (Requirements 15, 16, 12.2, 12.4–12.7, 17.10, 17.13) rendered with
 * the real provider, reducer, services and Formatter. This file proves the page behavior of Task
 * 26.1 only; the full Simulator suite (Task 26.2, `simulator.test.tsx`) adds the router-level
 * flows ("Open in Simulator" from the Scenarios page, leaving the Simulator) and the D-23 label
 * edge cases.
 *
 * Expected strings are literals worked out from the demo data (138,60 kWh, Rp207.900) and checked
 * against the Formatter output by the page itself, so a wrong number cannot be hidden by reusing
 * the page's own code.
 */
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  SCENARIO_LIMIT_MESSAGE,
  useAppliances,
  useScenarioService,
  useScenarios,
  useSettings,
  useWorkingScenario,
} from '@/app/hooks';
import {
  DISCLAIMER_ESTIMATE_STATEMENT,
  DISCLAIMER_POWER_STATEMENT,
  DISCLAIMER_SAVINGS_STATEMENT,
} from '@/components/shared/disclaimer';
import { SAVINGS_NOTE } from '@/components/shared/savings-value';
import { SimulatorRow } from '@/components/simulator/simulator-row';
import { NOT_APPLICABLE_TEXT } from '@/domain/formatting/format';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { SimulatorPage } from '@/pages/simulator-page';
import {
  COMPARISON_UNAVAILABLE_NOTICE,
  FIX_INPUTS_BEFORE_SAVING_TEXT,
  FIX_INPUTS_TO_COMPARE_MESSAGE,
  SCENARIO_SAVED_MESSAGE,
  SCENARIO_UPDATED_MESSAGE,
  SIMULATION_RESET_MESSAGE,
} from '@/pages/simulator-messages';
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
  expect(calls).toEqual([]);
});

interface Snapshot {
  appliances: ReturnType<typeof useAppliances>;
  settings: ReturnType<typeof useSettings>;
  scenarios: ReturnType<typeof useScenarios>;
  working: ReturnType<typeof useWorkingScenario>;
  openInSimulator: (id: string) => void;
}

/** Reads the application state next to the page so tests can compare it before and after. */
function Probe({ onSnapshot }: { onSnapshot: (snapshot: Snapshot) => void }) {
  const appliances = useAppliances();
  const settings = useSettings();
  const scenarios = useScenarios();
  const working = useWorkingScenario();
  const { openInSimulator } = useScenarioService();
  useEffect(() => {
    onSnapshot({ appliances, settings, scenarios, working, openInSimulator });
  });
  return null;
}

function setup(data: PersistedData = DEMO_DATA) {
  const snapshot: { current: Snapshot | null } = { current: null };
  const deps = { newId: sequentialIds(), now: fixedClock };
  const rendered = renderWithProviders(
    <>
      <SimulatorPage deps={deps} />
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

const input = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);
const energyCard = (): HTMLElement =>
  screen.getByRole('region', { name: 'Estimated energy (kWh)' });
const costCard = (): HTMLElement => screen.getByRole('region', { name: 'Estimated cost' });
const comparison = (): HTMLElement => screen.getByRole('region', { name: 'Estimated comparison' });
const type = (label: string, value: string): void => {
  fireEvent.change(input(label), { target: { value } });
};
const dataWith = (overrides: Partial<PersistedData>): PersistedData => ({
  ...DEMO_DATA,
  ...overrides,
});

describe('initial render', () => {
  it('shows the Baseline in the inputs and in the totals, with one h1, the title and the Disclaimer', () => {
    const { container, state } = setup();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Simulator' })).toBeVisible();
    expect(document.title).toBe('Simulator — PlugWise');
    expect(input('Hours per day: AC').value).toBe('8');
    expect(input('Days per period: AC').value).toBe('30');
    expect(input('Quantity: AC').value).toBe('1');
    expect(input('Hours per day: LED lamp').value).toBe('10');
    expect(screen.getByLabelText('Include in simulation: AC')).toBeChecked();
    // 15.14: power is read-only text, and no input can change it.
    expect(within(screen.getByRole('row', { name: /^AC/ })).getByText('500 W')).toBeVisible();
    expect(screen.queryByLabelText(/power/i)).toBeNull();
    expect(state().working.overrides).toEqual({});
    // 15.1: no Overrides, so Simulated equals Baseline.
    expect(within(energyCard()).getAllByText('138,60 kWh')).toHaveLength(2);
    expect(within(costCard()).getAllByText('Rp207.900')).toHaveLength(2);
    for (const statement of [
      DISCLAIMER_ESTIMATE_STATEMENT,
      DISCLAIMER_POWER_STATEMENT,
      DISCLAIMER_SAVINGS_STATEMENT,
    ]) {
      expect(container.textContent).toContain(statement);
    }
    expect(container.textContent).not.toMatch(/NaN|Infinity|undefined|null/);
  });

  it('memoizes the rows', () => {
    expect((SimulatorRow as unknown as { $$typeof: symbol }).$$typeof).toBe(
      Symbol.for('react.memo')
    );
  });
});

describe('valid edits', () => {
  it('stores one Override, shows the comparison and never changes the Baseline', () => {
    const { state } = setup();
    const before = state();
    type('Hours per day: AC', '4');
    expect(state().working.overrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
    expect(state().appliances).toBe(before.appliances);
    expect(state().settings).toBe(before.settings);
    expect(state().scenarios).toBe(before.scenarios);
    const energy = within(energyCard());
    expect(energy.getByText('138,60 kWh')).toBeVisible();
    expect(energy.getByText('78,60 kWh')).toBeVisible();
    expect(energy.getByText('-60,00 kWh')).toBeVisible();
    expect(energy.getByText('-43,3%')).toBeVisible();
    expect(energy.getByText('60,00 kWh')).toBeVisible();
    expect(energy.getByText('Estimated savings')).toBeVisible();
    expect(energy.getByRole('img', { name: 'Decrease' })).toBeVisible();
    const cost = within(costCard());
    expect(cost.getByText('Rp207.900')).toBeVisible();
    expect(cost.getByText('Rp117.900')).toBeVisible();
    expect(cost.getByText('-Rp90.000')).toBeVisible();
    expect(cost.getByText('-43,3%')).toBeVisible();
    expect(cost.getByText('Rp90.000')).toBeVisible();
    expect(cost.getByText('Estimated savings')).toBeVisible();
    expect(cost.getByRole('img', { name: 'Decrease' })).toBeVisible();
    // The other inputs keep their Baseline text.
    expect(input('Days per period: AC').value).toBe('30');
    expect(input('Hours per day: Laptop').value).toBe('8');
  });

  it('removes the Override when the Baseline value is typed again', () => {
    const { state } = setup();
    type('Hours per day: AC', '4');
    type('Hours per day: AC', '8');
    expect(state().working.overrides).toEqual({});
  });

  it('counts an excluded Appliance as zero only in the simulation', () => {
    const { state, user } = setup();
    return user.click(screen.getByLabelText('Include in simulation: AC')).then(() => {
      expect(state().working.overrides).toEqual({ 'demo-ac': { isExcluded: true } });
      expect(screen.getByLabelText('Include in simulation: AC')).not.toBeChecked();
      expect(within(energyCard()).getByText('138,60 kWh')).toBeVisible();
      expect(within(energyCard()).getByText('18,60 kWh')).toBeVisible();
      expect(state().appliances).toBe(DEMO_DATA.appliances);
    });
  });
});

describe('direction, labels and the realized-savings note', () => {
  it('shows Estimated increase with the Increase icon and no note or "savings"', () => {
    setup();
    type('Hours per day: AC', '12');
    const energy = within(energyCard());
    expect(energy.getByText('Estimated increase')).toBeVisible();
    expect(energy.getByRole('img', { name: 'Increase' })).toBeVisible();
    expect(within(costCard()).getByRole('img', { name: 'Increase' })).toBeVisible();
    expect(comparison().textContent).not.toMatch(/savings/i);
    expect(screen.queryByText(SAVINGS_NOTE)).toBeNull();
  });

  it('shows No visible change with its icon and no note while nothing is overridden', () => {
    setup();
    for (const card of [energyCard(), costCard()]) {
      expect(within(card).getByText('No visible change')).toBeVisible();
      expect(within(card).getByRole('img', { name: 'No visible change' })).toBeVisible();
    }
    expect(screen.queryByText(SAVINGS_NOTE)).toBeNull();
    expect(comparison().textContent).not.toMatch(/Estimated savings|Estimated increase/);
  });

  it('shows the note inside the card of each "Estimated savings" value and only there', () => {
    setup(dataWith({ settings: { ...DEMO_DATA.settings, tariffPerKwh: 0 } }));
    type('Hours per day: AC', '4');
    expect(within(energyCard()).getByText('Estimated savings')).toBeVisible();
    expect(within(energyCard()).getByText(SAVINGS_NOTE)).toBeVisible();
    // Tariff 0: the cost shows "No visible change", so its card has no note (12.7).
    expect(within(costCard()).getByText('No visible change')).toBeVisible();
    expect(within(costCard()).queryByText(SAVINGS_NOTE)).toBeNull();
    expect(screen.getAllByText(SAVINGS_NOTE)).toHaveLength(1);
  });

  it('shows the Not_Applicable_Indicator where the Baseline is zero, with the numeric difference', () => {
    setup(dataWith({ settings: { ...DEMO_DATA.settings, tariffPerKwh: 0 } }));
    type('Hours per day: AC', '4');
    expect(within(costCard()).getByText(NOT_APPLICABLE_TEXT)).toBeVisible();
    expect(within(costCard()).getAllByText('Rp0').length).toBeGreaterThan(0);
    expect(within(energyCard()).queryByText(NOT_APPLICABLE_TEXT)).toBeNull();
    expect(within(energyCard()).getByText('-43,3%')).toBeVisible();
  });
});

describe('invalid input', () => {
  it('hides every simulated value, keeps the Baseline and disables saving', async () => {
    const { state, container } = setup();
    type('Hours per day: AC', '4');
    // The simulated strings exist before the input becomes invalid.
    expect(container.textContent).toContain('78,60 kWh');
    expect(container.textContent).toContain('Rp117.900');
    type('Hours per day: AC', 'abc');
    const field = input('Hours per day: AC');
    expect(field.value).toBe('abc');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    const message = state().working.invalidInputs['demo-ac']?.hoursPerDay?.message ?? '';
    expect(message).not.toBe('');
    expect(screen.getByText(message)).toBeVisible();
    expect(field).toHaveAccessibleDescription(new RegExp(`Error:\\s*${message}`));
    // 15.6: the Overrides stay as they were.
    expect(state().working.overrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
    // 16.10: no earlier simulated value anywhere, and no difference, saving or percentage.
    const text = container.textContent;
    for (const stale of ['78,60 kWh', 'Rp117.900', '-60,00', '-Rp90.000', '-43,3%', '60,00 kWh']) {
      expect(text).not.toContain(stale);
    }
    // The Disclaimer legitimately says "Estimated savings differ", so look in the comparison area.
    expect(comparison().textContent).not.toMatch(
      /Estimated savings|Estimated increase|No visible change|Decrease/
    );
    expect(screen.queryByText(SAVINGS_NOTE)).toBeNull();
    expect(screen.queryByText('Simulated')).toBeNull();
    expect(screen.getByText(FIX_INPUTS_TO_COMPARE_MESSAGE)).toBeVisible();
    expect(within(energyCard()).getByText('138,60 kWh')).toBeVisible();
    expect(within(costCard()).getByText('Rp207.900')).toBeVisible();
    const save = screen.getByRole('button', { name: 'Save as new scenario' });
    expect(save).toBeDisabled();
    expect(screen.getByText(FIX_INPUTS_BEFORE_SAVING_TEXT)).toBeVisible();
    expect(save).toHaveAccessibleDescription(FIX_INPUTS_BEFORE_SAVING_TEXT);
    await waitFor(() => {
      expect(screen.getByText('Comparison hidden until the inputs are fixed.')).toBeVisible();
    });
    // Fixing the input brings the comparison back.
    type('Hours per day: AC', '4');
    expect(screen.queryByText(FIX_INPUTS_TO_COMPARE_MESSAGE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save as new scenario' })).toBeEnabled();
    expect(within(energyCard()).getByText('78,60 kWh')).toBeVisible();
  });
});

describe('unavailable calculation', () => {
  it('shows only the recorded message, no value, and disables saving', () => {
    const { container } = setup(
      dataWith({ settings: { ...DEMO_DATA.settings, tariffPerKwh: -1 } })
    );
    expect(screen.getByText(COMPARISON_UNAVAILABLE_NOTICE)).toBeVisible();
    expect(COMPARISON_UNAVAILABLE_NOTICE).toBe(
      'Perhitungan belum dapat dilakukan. Periksa kembali data dan pengaturan Anda.'
    );
    expect(screen.queryByRole('region', { name: 'Estimated energy (kWh)' })).toBeNull();
    expect(comparison().textContent).toBe(`Estimated comparison${COMPARISON_UNAVAILABLE_NOTICE}`);
    expect(container.textContent).not.toMatch(/138,60|207\.900|Baseline|Simulated/);
    expect(screen.getByRole('button', { name: 'Save as new scenario' })).toBeDisabled();
    expect(screen.queryByText(FIX_INPUTS_TO_COMPARE_MESSAGE)).toBeNull();
  });
});

describe('empty state', () => {
  it('shows the message, the add control, zero totals, both N/A values and the Disclaimer', () => {
    const { container } = setup(dataWith({ appliances: [] }));
    expect(screen.getByText('No appliances are registered.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add appliance' })).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(energyCard()).getAllByText('0,00 kWh').length).toBeGreaterThanOrEqual(2);
    expect(within(energyCard()).getByText(NOT_APPLICABLE_TEXT)).toBeVisible();
    expect(within(costCard()).getByText(NOT_APPLICABLE_TEXT)).toBeVisible();
    expect(container.textContent).toContain(DISCLAIMER_ESTIMATE_STATEMENT);
    expect(container.textContent).toContain(DISCLAIMER_SAVINGS_STATEMENT);
  });

  it('opens the appliance form from the empty state', async () => {
    const { user } = setup(dataWith({ appliances: [] }));
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    expect(screen.getByRole('dialog', { name: 'Add appliance' })).toBeVisible();
  });
});

describe('Reset simulation', () => {
  it('restores the Baseline text in the inputs and clears Overrides and errors', async () => {
    const { state, user } = setup();
    type('Hours per day: AC', '4');
    type('Quantity: Laptop', 'x');
    expect(input('Quantity: Laptop').value).toBe('x');
    const counter = state().working.resetCounter;
    await user.click(screen.getByRole('button', { name: 'Reset simulation' }));
    expect(state().working.resetCounter).toBe(counter + 1);
    expect(state().working.overrides).toEqual({});
    expect(state().working.invalidInputs).toEqual({});
    expect(input('Hours per day: AC').value).toBe('8');
    expect(input('Quantity: Laptop').value).toBe('1');
    expect(input('Quantity: Laptop')).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(FIX_INPUTS_BEFORE_SAVING_TEXT)).toBeNull();
    expect(state().appliances).toBe(DEMO_DATA.appliances);
    expect(await screen.findByText(SIMULATION_RESET_MESSAGE)).toBeVisible();
  });
});

describe('Save as new scenario', () => {
  it('validates the name, creates the Scenario, links it and keeps it independent', async () => {
    const { state, user } = setup();
    type('Hours per day: AC', '4');
    const trigger = screen.getByRole('button', { name: 'Save as new scenario' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Save as new scenario' });
    await user.type(within(dialog).getByLabelText(/Description/), 'Less AC');
    await user.click(within(dialog).getByRole('button', { name: 'Save scenario' }));
    // 15.13: name error adjacent to the input, entered description kept, nothing created.
    const name = within(dialog).getByLabelText(/Scenario name/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
    expect(within(dialog).getByLabelText(/Description/)).toHaveValue('Less AC');
    expect(state().scenarios).toHaveLength(0);
    expect(state().working.sourceScenarioId).toBeNull();
    await user.type(name, 'Less AC hours');
    await user.click(within(dialog).getByRole('button', { name: 'Save scenario' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    const [created] = state().scenarios;
    expect(state().scenarios).toHaveLength(1);
    expect(created).toEqual({
      id: 'id-1',
      name: 'Less AC hours',
      description: 'Less AC',
      applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
      createdAt: new Date(FIXED_NOW).toISOString(),
    } satisfies Scenario);
    expect(state().working.sourceScenarioId).toBe('id-1');
    expect(await screen.findByText(SCENARIO_SAVED_MESSAGE)).toBeVisible();
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
    expect(screen.getByRole('button', { name: 'Update scenario "Less AC hours"' })).toBeVisible();
    // 15.8: later edits leave the saved Scenario unchanged.
    type('Hours per day: AC', '2');
    expect(state().scenarios[0]?.applianceOverrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
    expect(state().appliances).toBe(DEMO_DATA.appliances);
  });

  it('Cancel creates nothing', async () => {
    const { state, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Save as new scenario' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toHaveLength(0);
  });

  it('states the 50-scenario limit and creates nothing', async () => {
    const full: Scenario[] = Array.from({ length: 50 }, (_, index) => ({
      id: `s-${index}`,
      name: `Scenario ${index}`,
      description: '',
      applianceOverrides: {},
      createdAt: '2025-01-01T00:00:00.000Z',
    }));
    const { state, user } = setup(dataWith({ scenarios: full }));
    await user.click(screen.getByRole('button', { name: 'Save as new scenario' }));
    const dialog = screen.getByRole('dialog', { name: 'Save as new scenario' });
    await user.type(within(dialog).getByLabelText(/Scenario name/), 'One too many');
    await user.click(within(dialog).getByRole('button', { name: 'Save scenario' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(SCENARIO_LIMIT_MESSAGE);
    expect(state().scenarios).toHaveLength(50);
    expect(within(dialog).getByLabelText(/Scenario name/)).toHaveValue('One too many');
  });
});

describe('Update scenario', () => {
  const saved: Scenario = {
    id: 'saved-1',
    name: 'Hemat AC',
    description: 'Four hours',
    applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
    createdAt: '2025-01-01T00:00:00.000Z',
  };

  function openSaved() {
    const rendered = setup(dataWith({ scenarios: [saved] }));
    act(() => {
      rendered.state().openInSimulator('saved-1');
    });
    return rendered;
  }

  it('starts from the saved Overrides and names the Scenario', () => {
    const { state } = openSaved();
    expect(state().working.sourceScenarioId).toBe('saved-1');
    expect(input('Hours per day: AC').value).toBe('4');
    expect(input('Hours per day: Laptop').value).toBe('8');
    expect(screen.getByRole('button', { name: 'Update scenario "Hemat AC"' })).toBeEnabled();
    expect(within(energyCard()).getByText('78,60 kWh')).toBeVisible();
  });

  it('Cancel leaves the Scenario unchanged and returns focus; confirm replaces only the Overrides', async () => {
    const { state, user } = openSaved();
    type('Quantity: AC', '2');
    const trigger = screen.getByRole('button', { name: 'Update scenario "Hemat AC"' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Update scenario' });
    expect(dialog).toHaveTextContent('Hemat AC');
    expect(dialog).toHaveTextContent('will be replaced');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toEqual([saved]);
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
    await user.click(trigger);
    await user.click(
      within(screen.getByRole('dialog', { name: 'Update scenario' })).getByRole('button', {
        name: 'Update scenario',
      })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state().scenarios).toEqual([
      { ...saved, applianceOverrides: { 'demo-ac': { hoursPerDay: 4, quantity: 2 } } },
    ]);
    expect(await screen.findByText(SCENARIO_UPDATED_MESSAGE)).toBeVisible();
    expect(state().appliances).toBe(DEMO_DATA.appliances);
  });

  it('is disabled with the helper text while an input is invalid and changes nothing', () => {
    const { state } = openSaved();
    type('Quantity: AC', 'x');
    const update = screen.getByRole('button', { name: 'Update scenario "Hemat AC"' });
    expect(update).toBeDisabled();
    expect(update).toHaveAccessibleDescription(FIX_INPUTS_BEFORE_SAVING_TEXT);
    expect(screen.getByRole('button', { name: 'Save as new scenario' })).toBeDisabled();
    expect(state().scenarios).toEqual([saved]);
  });
});
