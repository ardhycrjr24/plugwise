/**
 * Task 24.1: the Appliances page, form and dialogs, rendered with the real provider, reducer and
 * service hook. The full workflow suite (appliance-crud.test.tsx) belongs to Task 24.2.
 *
 * jsdom has no layout and no `inert` behavior; these tests check attributes, roles, focus and
 * state, not visual layout.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppliances, useScenarios } from '@/app/hooks';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { Scenario } from '@/domain/models/scenario';
import { APPLIANCE_LIMIT_MESSAGE } from '@/app/hooks';
import { DEMO_DATA_LABEL_TEXT } from '@/components/shared/demo-data-label';
import { AppliancesPage } from '@/pages/appliances-page';
import {
  renderWithProviders,
  type RenderWithProvidersOptions,
} from '../support/render-with-providers';

interface Captured {
  appliances: readonly Appliance[];
  scenarios: readonly Scenario[];
}

function renderPage(options: RenderWithProvidersOptions = {}) {
  const captured: Captured = { appliances: [], scenarios: [] };
  function Probe() {
    captured.appliances = useAppliances();
    captured.scenarios = useScenarios();
    return null;
  }
  const result = renderWithProviders(
    <>
      <AppliancesPage />
      <Probe />
    </>,
    options
  );
  return { ...result, captured };
}

function activeElement(): HTMLElement {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement)) throw new Error('No element has focus');
  return element;
}

const SENTINEL = 'SENTINEL-name-7f3a';

function manyAppliances(count: number): readonly Appliance[] {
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

const dataWith = (overrides: Partial<PersistedData>): PersistedData => ({
  ...DEMO_DATA,
  ...overrides,
});

async function fillValidForm(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.type(screen.getByLabelText(/^Name/), 'Fan');
  await user.selectOptions(screen.getByLabelText(/^Category/), 'Cooling');
  await user.type(screen.getByLabelText(/^Power/), '50');
  await user.type(screen.getByLabelText(/^Hours per day/), '4');
}

describe('AppliancesPage', () => {
  const consoleSpies = [] as ReturnType<typeof vi.spyOn>[];

  beforeEach(() => {
    for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) {
      consoleSpies.push(vi.spyOn(console, method).mockImplementation(() => undefined));
    }
  });

  afterEach(() => {
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    consoleSpies.length = 0;
  });

  it('lists every stored appliance with formatted estimates, labels, heading and title', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Appliances' })).toBeInTheDocument();
    expect(document.title).toBe('Appliances — PlugWise');
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(1 + DEMO_DATA.appliances.length);
    const acRow = within(table).getByRole('row', { name: /AC/ });
    expect(within(acRow).getByText('120,00 kWh')).toBeInTheDocument();
    expect(within(acRow).getByText('Rp180.000')).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Estimated energy' })).toBeVisible();
    expect(within(table).getByRole('columnheader', { name: 'Estimated cost' })).toBeVisible();
    expect(screen.getByText(DEMO_DATA_LABEL_TEXT)).toBeInTheDocument();
  });

  it('reveals both formulas inside a details element', async () => {
    const user = userEvent.setup();
    renderPage();
    const summary = screen.getByText('How these estimates are calculated');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    await user.click(summary);
    expect(summary.closest('details')).toHaveAttribute('open');
    expect(screen.getByText(/Energy \(kWh\) = \(Power \(W\)/)).toBeVisible();
    expect(screen.getByText(/Estimated cost = Energy \(kWh\) × Tariff per kWh/)).toBeVisible();
  });

  it('shows an empty state with one Add appliance control and no table', () => {
    renderPage({ data: dataWith({ appliances: [], isDemoData: false }) });
    expect(screen.getByText('No appliances are registered.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add appliance' })).toHaveLength(1);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(DEMO_DATA_LABEL_TEXT)).not.toBeInTheDocument();
  });

  it('adds a valid appliance, announces it and returns focus to the opener', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    const opener = screen.getByRole('button', { name: 'Add appliance' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Add appliance' });
    expect(within(dialog).getByLabelText(/^Days per billing period/)).toHaveValue('30');
    expect(within(dialog).getByLabelText(/^Quantity/)).toHaveValue('1');
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('');
    expect(within(dialog).getByLabelText(/^Category/)).toHaveValue('');
    // DP-35: the prompt is disabled and hidden, so role queries need `hidden: true` to see it.
    const prompt = within(dialog).getByText('Choose a category', { selector: 'option' });
    if (!(prompt instanceof HTMLOptionElement)) throw new Error('Prompt is not an option');
    expect(prompt).toBeDisabled();
    expect(prompt).toHaveAttribute('hidden');
    expect(prompt).toHaveValue('');
    expect(prompt.selected).toBe(true);
    expect(within(dialog).getByLabelText(/^Category/)).toHaveDisplayValue('Choose a category');
    expect(within(dialog).getAllByRole('option', { hidden: true })).toHaveLength(7);
    expect(within(dialog).getAllByRole('option')).toHaveLength(6);
    expect(activeElement()).toBe(within(dialog).getByLabelText(/^Name/));
    await fillValidForm(user);
    await user.click(within(dialog).getByRole('button', { name: 'Save appliance' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(captured.appliances).toHaveLength(4);
    expect(captured.appliances[3]).toMatchObject({
      name: 'Fan',
      category: 'Cooling',
      powerWatts: 50,
      hoursPerDay: 4,
      daysPerPeriod: 30,
      quantity: 1,
    });
    const existingIds = captured.appliances.slice(0, 3).map((appliance) => appliance.id);
    expect(existingIds).not.toContain(captured.appliances[3]?.id);
    expect(screen.getByRole('row', { name: /Fan/ })).toBeInTheDocument();
    expect(await screen.findByText('Appliance added.')).toBeInTheDocument();
    await waitFor(() => {
      expect(activeElement()).toBe(opener);
    });
    // Demo data is no longer untouched.
    expect(screen.queryByText(DEMO_DATA_LABEL_TEXT)).not.toBeInTheDocument();
  });

  it('shows field errors with ARIA wiring, keeps values, leaves state unchanged and announces', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), SENTINEL);
    await user.type(within(dialog).getByLabelText(/^Power/), '12abc');
    await user.click(within(dialog).getByRole('button', { name: 'Save appliance' }));

    expect(captured.appliances).toHaveLength(3);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue(SENTINEL);
    expect(within(dialog).getByLabelText(/^Name/)).not.toHaveAttribute('aria-invalid');

    const category = within(dialog).getByLabelText(/^Category/);
    const power = within(dialog).getByLabelText(/^Power/);
    for (const control of [category, power, within(dialog).getByLabelText(/^Hours per day/)]) {
      expect(control).toHaveAttribute('aria-invalid', 'true');
      const describedBy = control.getAttribute('aria-describedby') ?? '';
      const errorId = describedBy.split(' ').find((id) => id.endsWith('-error'));
      expect(errorId).toBeDefined();
      expect(document.getElementById(errorId ?? '')).toHaveTextContent('Error:');
    }
    // The power input is described by both its help text and its error.
    expect(power.getAttribute('aria-describedby')?.split(' ')).toHaveLength(2);
    expect(await screen.findByText('3 fields need attention')).toBeInTheDocument();
    expect(activeElement()).toBe(category);

    // 6.13: a field with an error is re-validated while typing.
    await user.selectOptions(category, 'Cooling');
    expect(category).not.toHaveAttribute('aria-invalid');
    expect(power).toHaveAttribute('aria-invalid', 'true');
    // The error text must not echo the sentinel the user typed.
    expect(dialog.textContent).not.toContain('12abc');
  });

  it('lets the user choose a category but not re-select the prompt, and still reports a missing one', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    const dialog = screen.getByRole('dialog', { name: 'Add appliance' });
    const category = within(dialog).getByLabelText(/^Category/);
    // A missing category is reported by the domain validator on submit.
    await user.type(within(dialog).getByLabelText(/^Name/), 'Fan');
    await user.click(within(dialog).getByRole('button', { name: 'Save appliance' }));
    expect(captured.appliances).toHaveLength(3);
    expect(category).toHaveAttribute('aria-invalid', 'true');
    expect(dialog).toHaveTextContent('Choose a category.');
    await user.selectOptions(category, 'Kitchen');
    expect(category).toHaveValue('Kitchen');
    expect(category).not.toHaveAttribute('aria-invalid');
    // The disabled prompt cannot be selected again.
    await user.selectOptions(category, '');
    expect(category).toHaveValue('Kitchen');
  });
  it('edits an appliance, prefilled, and returns focus to its Edit button', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    const opener = screen.getByRole('button', { name: 'Edit AC' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Edit appliance' });
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('AC');
    expect(within(dialog).getByLabelText(/^Category/)).toHaveValue('Cooling');
    expect(within(dialog).getByLabelText(/^Power/)).toHaveValue('500');
    expect(within(dialog).queryByText('Choose a category', { selector: 'option' })).toBeNull();
    expect(within(dialog).getByLabelText(/^Category/)).toHaveDisplayValue('Cooling');
    const hours = within(dialog).getByLabelText(/^Hours per day/);
    await user.clear(hours);
    await user.type(hours, '4');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(captured.appliances[0]).toMatchObject({ id: 'demo-ac', hoursPerDay: 4 });
    const acRow = screen.getByRole('row', { name: /AC/ });
    expect(within(acRow).getByText('60,00 kWh')).toBeInTheDocument();
    expect(await screen.findByText('Appliance updated.')).toBeInTheDocument();
    await waitFor(() => {
      expect(activeElement()).toBe(screen.getByRole('button', { name: 'Edit AC' }));
    });
  });

  it('Escape closes the form, discards entries and returns focus', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    const opener = screen.getByRole('button', { name: 'Edit AC' });
    await user.click(opener);
    const name = screen.getByLabelText(/^Name/);
    await user.type(name, ' changed');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(captured.appliances[0]?.name).toBe('AC');
    await waitFor(() => {
      expect(activeElement()).toBe(opener);
    });
    await user.click(opener);
    expect(screen.getByLabelText(/^Name/)).toHaveValue('AC');
  });

  it('keeps Tab inside the open form dialog', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    const dialog = screen.getByRole('dialog');
    await user.tab({ shift: true });
    expect(dialog).toContainElement(activeElement());
  });

  it('delete dialog names the appliance and the scenario count, focuses Cancel, and cancel changes nothing', async () => {
    const user = userEvent.setup();
    const scenario: Scenario = {
      id: 'sc-1',
      name: 'Saver',
      description: '',
      applianceOverrides: { 'demo-ac': { hoursPerDay: 2 } },
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    const { captured } = renderPage({ data: dataWith({ scenarios: [scenario] }) });
    const opener = screen.getByRole('button', { name: 'Delete AC' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Delete appliance' });
    expect(dialog).toHaveTextContent('AC');
    expect(dialog).toHaveTextContent('1 saved scenario');
    expect(dialog).toHaveTextContent('overrides will be removed');
    expect(activeElement()).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(captured.appliances).toHaveLength(3);
    expect(captured.scenarios[0]?.applianceOverrides).toEqual({ 'demo-ac': { hoursPerDay: 2 } });
    await waitFor(() => {
      expect(activeElement()).toBe(opener);
    });
  });

  it('states 0 scenarios when none reference the appliance', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Delete AC' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('0 saved scenarios');
  });

  it('confirmed delete removes the appliance and its overrides, announces, and focuses the next Edit', async () => {
    const user = userEvent.setup();
    const scenario: Scenario = {
      id: 'sc-1',
      name: 'Saver',
      description: '',
      applianceOverrides: { 'demo-ac': { hoursPerDay: 2 }, 'demo-laptop': { quantity: 2 } },
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    const { captured } = renderPage({ data: dataWith({ scenarios: [scenario] }) });
    await user.click(screen.getByRole('button', { name: 'Delete AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete appliance' }));
    expect(captured.appliances.map((appliance) => appliance.id)).toEqual([
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(captured.scenarios[0]?.applianceOverrides).toEqual({ 'demo-laptop': { quantity: 2 } });
    expect(await screen.findByText('Appliance deleted.')).toBeInTheDocument();
    await waitFor(() => {
      expect(activeElement()).toBe(screen.getByRole('button', { name: 'Edit Laptop' }));
    });
  });

  it('after deleting the last row focus goes to the previous Edit, then to Add appliance when empty', async () => {
    const user = userEvent.setup();
    renderPage({
      data: dataWith({ appliances: DEMO_DATA.appliances.slice(0, 2), isDemoData: false }),
    });
    await user.click(screen.getByRole('button', { name: 'Delete Laptop' }));
    await user.click(screen.getByRole('button', { name: 'Delete appliance' }));
    await waitFor(() => {
      expect(activeElement()).toBe(screen.getByRole('button', { name: 'Edit AC' }));
    });
    await user.click(screen.getByRole('button', { name: 'Delete AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete appliance' }));
    await waitFor(() => {
      expect(activeElement()).toBe(screen.getByRole('button', { name: 'Add appliance' }));
    });
  });

  it('duplicates immediately with the copy name and announces', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Duplicate AC' }));
    expect(captured.appliances).toHaveLength(4);
    expect(captured.appliances.some((appliance) => appliance.name === 'AC (copy)')).toBe(true);
    expect(screen.getByRole('row', { name: /AC \(copy\)/ })).toBeInTheDocument();
    expect(await screen.findByText('Appliance duplicated.')).toBeInTheDocument();
  });

  it('at 200 appliances shows the limit message and blocks add and duplicate', () => {
    renderPage({ data: dataWith({ appliances: manyAppliances(200), isDemoData: false }) });
    expect(screen.getByText(APPLIANCE_LIMIT_MESSAGE)).toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add appliance' });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription(APPLIANCE_LIMIT_MESSAGE);
    expect(screen.getByRole('button', { name: 'Duplicate Device 0' })).toBeDisabled();
  });

  it('a second submission within one opening adds one appliance', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    await fillValidForm(user);
    const form = screen.getByRole('dialog').querySelector('form');
    if (form === null) throw new Error('form not found');
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(captured.appliances).toHaveLength(4);
    expect(await screen.findAllByText('Appliance added.')).toHaveLength(1);
  });

  it('never logs entered values after a failed submit', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Add appliance' }));
    await user.type(screen.getByLabelText(/^Name/), SENTINEL);
    await user.click(screen.getByRole('button', { name: 'Save appliance' }));
    for (const spy of consoleSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(SENTINEL);
    }
  });
});
