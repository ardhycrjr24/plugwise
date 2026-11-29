/**
 * Limited visual polish: consistent notice text tokens, the Settings tariff heading, the Simulator
 * "(read-only)" header and the lone Scenario card. Class assertions check tokens only; real
 * geometry is measured in tests/e2e/responsive.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DashboardPage } from '@/pages/dashboard-page';
import { SettingsPage } from '@/pages/settings-page';
import { SimulatorTable } from '@/components/simulator/simulator-table';
import { ScenarioList } from '@/components/scenarios/scenario-list';
import { DemoDataLabel, DEMO_DATA_LABEL_TEXT } from '@/components/shared/demo-data-label';
import { Disclaimer, DISCLAIMER_ESTIMATE_STATEMENT } from '@/components/shared/disclaimer';
import {
  EXAMPLE_TARIFF_TEXT,
  ExampleTariffNotice,
} from '@/components/shared/example-tariff-notice';
import { renderWithProviders } from '../support/render-with-providers';

describe('notice text consistency', () => {
  it('gives the sample-data label, tariff notice and Disclaimer the same colour and size', () => {
    const { container } = render(
      <>
        <DemoDataLabel />
        <ExampleTariffNotice />
        <Disclaimer />
      </>
    );
    const demo = screen.getByText(DEMO_DATA_LABEL_TEXT);
    const tariffRoot = screen.getByText(EXAMPLE_TARIFF_TEXT).parentElement;
    const disclaimer = screen.getByRole('region', { name: 'Disclaimer' });
    for (const element of [demo, tariffRoot, disclaimer]) {
      expect(element).toHaveClass('text-ink-muted', 'text-sm');
    }
    expect(container.querySelectorAll('.text-ink')).toHaveLength(0);
    expect(screen.getByText(DISCLAIMER_ESTIMATE_STATEMENT, { exact: false })).toBeInTheDocument();
  });

  it('keeps the tariff notice distinguishable by weight and its link on the Dashboard', () => {
    renderWithProviders(<DashboardPage />);
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toHaveClass('font-medium');
    expect(screen.getByRole('link', { name: /settings/i })).toHaveClass('text-accent', 'underline');
  });
});

describe('Settings tariff heading', () => {
  it('shows "Electricity tariff" as an h2 under the single h1', () => {
    renderWithProviders(<SettingsPage />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const heading = screen.getByRole('heading', { level: 2, name: 'Electricity tariff' });
    expect(heading).toHaveClass('text-xl', 'font-semibold');
    expect(screen.getByRole('heading', { level: 2, name: 'Your data' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Tariff/)).toBeInTheDocument();
  });
});

describe('Simulator header', () => {
  it('keeps the name "Power (read-only)" and lets only the space break', () => {
    render(
      <SimulatorTable
        appliances={[]}
        overrides={{}}
        invalidInputs={{}}
        resetCounter={0}
        onInputChange={() => undefined}
        onIncludedChange={() => undefined}
      />
    );
    const header = screen.getByRole('columnheader', { name: 'Power (read-only)' });
    expect(header).toHaveTextContent('Power (read-only)');
    expect(screen.getByText('(read-only)')).toHaveClass('whitespace-nowrap');
  });
});

describe('ScenarioList layout', () => {
  const noop = (): void => undefined;
  const props = {
    results: null,
    selectedIds: [],
    onCompareChange: noop,
    onOpenInSimulator: noop,
    onRename: noop,
    onDelete: noop,
  };
  const scenario = (id: string) => ({
    id,
    name: `Scenario ${id}`,
    description: '',
    applianceOverrides: {},
    createdAt: '2025-01-01T00:00:00.000Z',
  });

  it('caps a lone card at a readable width and uses two columns from md for several', () => {
    const { container, rerender } = renderWithProviders(
      <ScenarioList {...props} scenarios={[scenario('a')]} />
    );
    const list = (): Element | null => container.querySelector('ul');
    expect(list()).toHaveClass('max-w-2xl', 'grid-cols-1');
    expect(list()).not.toHaveClass('md:grid-cols-2');
    rerender(<ScenarioList {...props} scenarios={[scenario('a'), scenario('b')]} />);
    expect(list()).toHaveClass('grid-cols-1', 'md:grid-cols-2');
    expect(list()).not.toHaveClass('max-w-2xl');
  });
});
