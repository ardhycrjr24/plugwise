/**
 * Task 25.1: the Settings page, form, tariff status and example-tariff flow, rendered with the real
 * provider, reducer and Settings service. The full tariff/settings suite (tariff-change.test.tsx)
 * belongs to Task 25.2; export, import and reset belong to Task 28.1.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings, useSettingsService, type SettingsService } from '@/app/hooks';
import { useUnsavedChanges, type UnsavedChangesReader } from '@/app/unsaved-changes';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { ElectricitySettings } from '@/domain/models/settings';
import { SettingsPage } from '@/pages/settings-page';
import {
  renderWithProviders,
  type RenderWithProvidersOptions,
} from '../support/render-with-providers';

interface Captured {
  settings: ElectricitySettings;
  /** Every distinct stored Settings object seen, in order: one entry per state change. */
  history: ElectricitySettings[];
  service: SettingsService;
  unsaved: UnsavedChangesReader;
}

function renderPage(options: RenderWithProvidersOptions = {}) {
  const captured = {} as Captured;
  captured.history = [];
  function Probe() {
    captured.settings = useSettings();
    captured.service = useSettingsService();
    captured.unsaved = useUnsavedChanges();
    if (!captured.history.includes(captured.settings)) {
      captured.history.push(captured.settings);
    }
    return null;
  }
  const result = renderWithProviders(
    <>
      <SettingsPage />
      <Probe />
    </>,
    options
  );
  return { ...result, captured };
}

const confirmedData: PersistedData = {
  ...DEMO_DATA,
  settings: { ...DEMO_DATA.settings, isExampleTariff: false },
};

const tariffField = (): HTMLElement => screen.getByLabelText(/^Tariff/);
const currencyField = (): HTMLElement => screen.getByLabelText(/^Currency/);
const billingField = (): HTMLElement => screen.getByLabelText(/^Billing period/);

async function replaceText(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  text: string
): Promise<void> {
  await user.clear(field);
  if (text !== '') await user.type(field, text);
}

/** The visible message in the form, not the copy in the live region. */
function savedMessage(): HTMLElement | null {
  const form = document.querySelector('form');
  if (form === null) throw new Error('No form');
  return within(form).queryByText('Settings saved.');
}

function liveRegion(politeness: 'polite' | 'assertive'): HTMLElement {
  const region = document.querySelector<HTMLElement>(`[aria-live="${politeness}"]`);
  if (region === null) throw new Error(`No ${politeness} live region`);
  return region;
}

function errorMessageOf(field: HTMLElement): string {
  const ids = (field.getAttribute('aria-describedby') ?? '').split(' ');
  const text = ids
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .find((content) => content.startsWith('Error:'));
  return text ?? '';
}

describe('SettingsPage', () => {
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

  it('shows the heading, title, stored values, a one-option currency list and the storage notice', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(document.title).toBe('Settings — PlugWise');
    expect(tariffField()).toHaveValue('1500');
    expect(billingField()).toHaveValue('30');
    expect(currencyField()).toHaveValue('IDR');
    const options = within(currencyField()).getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveValue('IDR');
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeInTheDocument();
    expect(screen.getByText(/stored only in this browser on this device/i)).toBeVisible();
    expect(screen.getByText(/not backed up remotely/i)).toBeVisible();
  });

  it('shows the example status, formatted tariff, billing period and the confirm control', () => {
    renderPage();
    const status = document.getElementById(
      (tariffField().getAttribute('aria-describedby') ?? '').split(' ')[0] ?? ''
    );
    expect(status).not.toBeNull();
    expect(status).toHaveTextContent('Example tariff');
    expect(status).toHaveTextContent('Rp1.500 per kWh');
    expect(status).toHaveTextContent('30 days');
    expect(
      screen.getByText(/example value and is not an official or verified tariff/i)
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Confirm tariff' })).toBeInTheDocument();
  });

  it('shows "Your tariff" and no example notice or confirm control for a confirmed tariff', () => {
    renderPage({ data: confirmedData });
    expect(screen.getByText('Your tariff')).toBeVisible();
    expect(screen.queryByText('Example tariff')).not.toBeInTheDocument();
    expect(screen.queryByText(/example value/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm tariff' })).not.toBeInTheDocument();
  });

  it('saves valid values, announces politely, shows the saved message and clears the example flag', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await replaceText(user, tariffField(), '2000');
    await replaceText(user, billingField(), '31');
    // 7.9: nothing stored changes before the save.
    expect(captured.settings).toEqual(DEMO_DATA.settings);
    expect(screen.getByText('Example tariff')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(captured.settings).toEqual({
      tariffPerKwh: 2000,
      currency: 'IDR',
      billingPeriodDays: 31,
      isExampleTariff: false,
    });
    expect(savedMessage()).toBeVisible();
    await waitFor(() => {
      expect(within(liveRegion('polite')).getByText('Settings saved.')).toBeInTheDocument();
    });
    expect(screen.getByText('Your tariff')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirm tariff' })).not.toBeInTheDocument();
    expect(screen.queryByText(/example value/i)).not.toBeInTheDocument();
  });

  it('keeps the example flag when the saved tariff is numerically equal, whatever the text', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await replaceText(user, tariffField(), '1500.00');
    await replaceText(user, billingField(), '31');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(captured.settings).toEqual({ ...DEMO_DATA.settings, billingPeriodDays: 31 });
    expect(captured.settings.isExampleTariff).toBe(true);
    expect(screen.getByText('Example tariff')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Confirm tariff' })).toBeInTheDocument();
  });

  it('accepts a tariff of 0 and the billing period limits', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage({ data: { ...confirmedData, appliances: [] } });
    await replaceText(user, tariffField(), '0');
    await replaceText(user, billingField(), '1');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(captured.settings).toMatchObject({ tariffPerKwh: 0, billingPeriodDays: 1 });
  });

  it.each([
    ['tariff', '-1'],
    ['tariff', '100000.01'],
    ['tariff', '1.234'],
    ['tariff', ''],
    ['tariff', 'abc'],
    ['billing', '0'],
    ['billing', '30.5'],
    ['billing', '367'],
    ['billing', ''],
  ])('rejects %s "%s" with an adjacent error and changes nothing', async (which, text) => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    const field = which === 'tariff' ? tariffField() : billingField();
    await replaceText(user, field, text);
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(errorMessageOf(field)).toMatch(/^Error: \S/);
    expect(field).toHaveValue(text);
    expect(field).toHaveFocus();
    expect(captured.settings).toEqual(DEMO_DATA.settings);
    expect(savedMessage()).not.toBeInTheDocument();
    expect(screen.getByText('Example tariff')).toBeVisible();
  });

  it('reports every invalid field at once, focuses the first, announces, and clears errors on fix', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await replaceText(user, tariffField(), '-5');
    await replaceText(user, billingField(), '0');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(tariffField()).toHaveAttribute('aria-invalid', 'true');
    expect(billingField()).toHaveAttribute('aria-invalid', 'true');
    expect(tariffField()).toHaveFocus();
    expect(tariffField()).toHaveValue('-5');
    expect(billingField()).toHaveValue('0');
    await waitFor(() => {
      expect(within(liveRegion('assertive')).getByText('2 fields need attention')).toBeVisible();
    });
    expect(captured.settings).toEqual(DEMO_DATA.settings);
    // 8.9: the error of a field is removed as soon as the value passes.
    await user.clear(tariffField());
    expect(tariffField()).toHaveAttribute('aria-invalid', 'true');
    await user.type(tariffField(), '1600');
    expect(tariffField()).not.toHaveAttribute('aria-invalid');
    expect(tariffField().getAttribute('aria-describedby')).not.toMatch(/error/);
    expect(errorMessageOf(tariffField())).toBe('');
    expect(billingField()).toHaveAttribute('aria-invalid', 'true');
  });

  it('confirms the tariff through the service: flag false, other fields unchanged, notice removed', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Confirm tariff' }));
    expect(captured.settings).toEqual({ ...DEMO_DATA.settings, isExampleTariff: false });
    expect(screen.queryByRole('button', { name: 'Confirm tariff' })).not.toBeInTheDocument();
    expect(screen.queryByText(/example value/i)).not.toBeInTheDocument();
    expect(screen.getByText('Your tariff')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toHaveFocus();
    await waitFor(() => {
      expect(within(liveRegion('polite')).getByText('Tariff confirmed.')).toBeInTheDocument();
    });
  });

  it('keeps typed values when the tariff is confirmed in the middle of an edit', async () => {
    const user = userEvent.setup();
    renderPage();
    await replaceText(user, tariffField(), '1750');
    await user.click(screen.getByRole('button', { name: 'Confirm tariff' }));
    expect(tariffField()).toHaveValue('1750');
  });

  it('blocks a billing period below stored days, names the affected items and changes nothing', async () => {
    const user = userEvent.setup();
    const data: PersistedData = {
      ...DEMO_DATA,
      scenarios: [
        {
          id: 'scenario-1',
          name: 'Summer plan',
          description: '',
          applianceOverrides: { 'demo-ac': { daysPerPeriod: 25 } },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    const { captured } = renderPage({ data });
    await replaceText(user, billingField(), '20');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    const message = errorMessageOf(billingField());
    expect(billingField()).toHaveAttribute('aria-invalid', 'true');
    for (const name of ['AC', 'Laptop', 'LED lamp', 'Summer plan']) {
      expect(message).toContain(name);
    }
    expect(billingField()).toHaveFocus();
    expect(billingField()).toHaveValue('20');
    expect(captured.settings).toEqual(DEMO_DATA.settings);
    expect(savedMessage()).not.toBeInTheDocument();
    await waitFor(() => {
      expect(within(liveRegion('assertive')).getByText(/Summer plan/)).toBeInTheDocument();
    });
    // 8.9: a different value that passes validation removes the message.
    await replaceText(user, billingField(), '30');
    expect(billingField()).not.toHaveAttribute('aria-invalid');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(captured.settings.billingPeriodDays).toBe(30);
  });

  it('names only scenarios when only a saved override exceeds the new period', async () => {
    const user = userEvent.setup();
    const data: PersistedData = {
      ...DEMO_DATA,
      appliances: DEMO_DATA.appliances.map((appliance) => ({ ...appliance, daysPerPeriod: 10 })),
      scenarios: [
        {
          id: 'scenario-1',
          name: 'Long month',
          description: '',
          applianceOverrides: { 'demo-ac': { daysPerPeriod: 28 } },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    const { captured } = renderPage({ data });
    await replaceText(user, billingField(), '15');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    const message = errorMessageOf(billingField());
    expect(message).toContain('Long month');
    expect(message).not.toContain('Affected appliances');
    expect(captured.settings).toEqual(DEMO_DATA.settings);
  });

  it('registers an Unsaved_Change while the form is dirty and removes it after a revert or a save', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    expect(captured.unsaved.hasUnsavedChanges()).toBe(false);
    await user.type(tariffField(), '5');
    expect(captured.unsaved.hasUnsavedChanges()).toBe(true);
    await user.type(tariffField(), '{Backspace}');
    expect(captured.unsaved.hasUnsavedChanges()).toBe(false);
    await replaceText(user, billingField(), '31');
    expect(captured.unsaved.hasUnsavedChanges()).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(captured.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('removes the Unsaved_Change when the page unmounts', async () => {
    const user = userEvent.setup();
    const { captured, unmount } = renderPage();
    await user.type(tariffField(), '5');
    expect(captured.unsaved.hasUnsavedChanges()).toBe(true);
    const reader = captured.unsaved;
    unmount();
    expect(reader.hasUnsavedChanges()).toBe(false);
  });

  it('starts over from the stored values when they change outside the form', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await replaceText(user, tariffField(), '999');
    act(() => {
      captured.service.saveSettings({
        tariffPerKwh: '1800',
        currency: 'IDR',
        billingPeriodDays: '30',
      });
    });
    expect(tariffField()).toHaveValue('1800');
    expect(captured.unsaved.hasUnsavedChanges()).toBe(false);
    expect(screen.getByText('Your tariff')).toBeVisible();
  });

  it('saves once when the button is double-clicked', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await replaceText(user, tariffField(), '2100');
    const before = captured.history.length;
    await user.dblClick(screen.getByRole('button', { name: 'Save settings' }));
    expect(captured.history.length - before).toBe(1);
    expect(captured.settings.tariffPerKwh).toBe(2100);
  });

  it('can be completed with the keyboard alone', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Confirm tariff' })).toHaveFocus();
    await user.tab();
    expect(tariffField()).toHaveFocus();
    await user.keyboard('{Control>}a{/Control}2200');
    await user.tab();
    expect(currencyField()).toHaveFocus();
    await user.tab();
    expect(billingField()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save settings' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(captured.settings.tariffPerKwh).toBe(2200);
    expect(savedMessage()).toBeVisible();
  });

  it('submits with Enter inside a field', async () => {
    const user = userEvent.setup();
    const { captured } = renderPage();
    await replaceText(user, billingField(), '32');
    await user.keyboard('{Enter}');
    expect(captured.settings.billingPeriodDays).toBe(32);
  });

  it('clears the saved message when a field is edited again', async () => {
    const user = userEvent.setup();
    renderPage();
    await replaceText(user, billingField(), '32');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(savedMessage()).toBeVisible();
    await user.type(billingField(), '1');
    expect(savedMessage()).not.toBeInTheDocument();
  });

  it('shows no storage identifier, key or snapshot text on the page', () => {
    renderPage();
    const text = document.body.textContent;
    expect(text).not.toMatch(/localStorage|plugwise:|snapshot|undefined|NaN|Infinity/i);
  });
});
