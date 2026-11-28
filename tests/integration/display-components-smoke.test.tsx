/**
 * Smoke test for the Task 21.2 display and feedback components. Task 21.4 adds the full suite
 * (shared-components, dialogs-a11y, error-boundary).
 */
import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Banner } from '@/components/shared/banner';
import { ChangeIndicator } from '@/components/shared/change-indicator';
import {
  DISCLAIMER_ESTIMATE_STATEMENT,
  DISCLAIMER_POWER_STATEMENT,
  DISCLAIMER_SAVINGS_STATEMENT,
  Disclaimer,
} from '@/components/shared/disclaimer';
import { DisplayValue } from '@/components/shared/display-value';
import { LiveAnnouncer } from '@/components/shared/live-announcer';
import { useAnnouncer } from '@/hooks/use-announcer';
import { PageHeading } from '@/components/shared/page-heading';
import { SAVINGS_NOTE, SavingsValue } from '@/components/shared/savings-value';
import {
  NOT_APPLICABLE_TEXT,
  OUT_OF_RANGE_TEXT,
  formatCost,
  formatEnergy,
  formatPercentageChange,
} from '@/domain/formatting/format';

const FORBIDDEN = /NaN|Infinity|undefined|null/;

describe('DisplayValue', () => {
  it('renders text, Not_Applicable, out-of-range and error without forbidden words', () => {
    const { container } = render(
      <div>
        <DisplayValue value={formatEnergy(15.6)} />
        <DisplayValue value={formatPercentageChange(null)} />
        <DisplayValue value={formatCost({ kind: 'outOfRange' })} />
        <DisplayValue value={formatEnergy(Number.NaN)} />
        <DisplayValue value={formatCost(undefined)} />
        <DisplayValue value={formatCost(Number.POSITIVE_INFINITY)} />
      </div>
    );
    expect(screen.getByText('15,60 kWh')).toBeInTheDocument();
    expect(screen.getByText(NOT_APPLICABLE_TEXT)).toBeInTheDocument();
    expect(screen.getByText(OUT_OF_RANGE_TEXT)).toBeInTheDocument();
    expect(screen.getAllByText('Value unavailable')).toHaveLength(3);
    expect(screen.getAllByText('—')).toHaveLength(3);
    expect(container.textContent).not.toMatch(FORBIDDEN);
  });
});

describe('ChangeIndicator and SavingsValue', () => {
  it('names the direction from the displayed value', () => {
    render(
      <div>
        <ChangeIndicator difference={-60} kind="energy" />
        <ChangeIndicator difference={60} kind="energy" />
        <ChangeIndicator difference={-0.004} kind="energy" />
      </div>
    );
    expect(screen.getByRole('img', { name: 'Decrease' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Increase' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'No visible change' })).toBeInTheDocument();
  });

  it('shows the savings note only with "Estimated savings"', () => {
    const { rerender } = render(<SavingsValue saved={60} kind="energy" />);
    expect(screen.getByText('Estimated savings')).toBeInTheDocument();
    expect(screen.getByText('60,00 kWh')).toBeInTheDocument();
    expect(screen.getByText(SAVINGS_NOTE)).toBeInTheDocument();

    rerender(<SavingsValue saved={-60} kind="energy" />);
    expect(screen.getByText('Estimated increase')).toBeInTheDocument();
    expect(screen.getByText('60,00 kWh')).toBeInTheDocument();
    expect(screen.queryByText(SAVINGS_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText(/savings/i)).not.toBeInTheDocument();

    rerender(<SavingsValue saved={0.4} kind="cost" />);
    expect(screen.getByText('No visible change')).toBeInTheDocument();
    expect(screen.queryByText(SAVINGS_NOTE)).not.toBeInTheDocument();
  });
});

describe('Banner', () => {
  it('renders no dismiss control when persistent and a labeled one when dismissible', async () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <Banner tone="warning" persistent onDismiss={onDismiss}>
        Changes are not being saved.
      </Banner>
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    rerender(
      <Banner tone="info" onDismiss={onDismiss}>
        Notice
      </Banner>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

function Announcer({ message, count }: { message: string; count: number }) {
  const announce = useAnnouncer();
  useEffect(() => {
    for (let i = 0; i < count; i += 1) announce(message, 'polite');
  }, [announce, message, count]);
  return null;
}

describe('LiveAnnouncer', () => {
  it('has both regions at mount and announces each occurrence once without moving focus', async () => {
    const { rerender } = render(
      <LiveAnnouncer>
        <button type="button">Focus me</button>
        <Announcer message="Saved" count={0} />
      </LiveAnnouncer>
    );
    const polite = screen.getByTestId('live-polite');
    expect(polite).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByTestId('live-assertive')).toHaveAttribute('aria-live', 'assertive');
    expect(polite).toBeEmptyDOMElement();

    const button = screen.getByRole('button', { name: 'Focus me' });
    button.focus();

    rerender(
      <LiveAnnouncer>
        <button type="button">Focus me</button>
        <Announcer message="Saved" count={2} />
      </LiveAnnouncer>
    );
    await waitFor(() => {
      expect(polite.querySelectorAll('p')).toHaveLength(2);
    });
    expect(Array.from(polite.querySelectorAll('p')).map((p) => p.textContent)).toEqual([
      'Saved',
      'Saved',
    ]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(polite.querySelectorAll('p')).toHaveLength(2);
    expect(button).toHaveFocus();
  });
});

describe('PageHeading and Disclaimer', () => {
  it('renders an h1 with tabindex -1', () => {
    render(<PageHeading title="Dashboard" />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Dashboard' });
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('contains the three statements', () => {
    render(<Disclaimer />);
    const text = screen.getByRole('region', { name: 'Disclaimer' }).textContent;
    for (const statement of [
      DISCLAIMER_ESTIMATE_STATEMENT,
      DISCLAIMER_POWER_STATEMENT,
      DISCLAIMER_SAVINGS_STATEMENT,
    ]) {
      expect(text).toContain(statement);
    }
  });
});
