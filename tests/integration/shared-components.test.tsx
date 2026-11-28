/**
 * Task 21.4: shared display, feedback and form components.
 *
 * Covers 11.10–11.12 (no "NaN"/"Infinity"/"undefined"/"null"), 12.4, 12.6, 12.7, 16.8, 20.5,
 * 33.6, 33.7 and 33.8. Class-name assertions (for example `sr-only`) check the token only: jsdom
 * does not lay out the page, so real visibility and sizes are checked later in Playwright.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import { Banner } from '@/components/shared/banner';
import type { BannerTone } from '@/components/shared/banner';
import { Button } from '@/components/shared/button';
import { ChangeIndicator } from '@/components/shared/change-indicator';
import { Checkbox } from '@/components/shared/checkbox';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DecimalInput } from '@/components/shared/decimal-input';
import { DEMO_DATA_LABEL_TEXT, DemoDataLabel } from '@/components/shared/demo-data-label';
import {
  DISCLAIMER_ESTIMATE_STATEMENT,
  DISCLAIMER_POWER_STATEMENT,
  DISCLAIMER_SAVINGS_STATEMENT,
  Disclaimer,
} from '@/components/shared/disclaimer';
import { DisplayValue, VALUE_UNAVAILABLE_TEXT } from '@/components/shared/display-value';
import { EmptyState } from '@/components/shared/empty-state';
import { EstimateLabel } from '@/components/shared/estimate-label';
import {
  EXAMPLE_TARIFF_TEXT,
  ExampleTariffNotice,
} from '@/components/shared/example-tariff-notice';
import { FormField } from '@/components/shared/form-field';
import { IconButton } from '@/components/shared/icon-button';
import { IntegerInput } from '@/components/shared/integer-input';
import { LiveAnnouncer } from '@/components/shared/live-announcer';
import { Modal } from '@/components/shared/modal';
import { PageHeading } from '@/components/shared/page-heading';
import { SAVINGS_NOTE, SavingsValue } from '@/components/shared/savings-value';
import { ScrollRegion } from '@/components/shared/scroll-region';
import { SelectInput } from '@/components/shared/select-input';
import { VisuallyHidden } from '@/components/shared/visually-hidden';
import type { GuardedNumber } from '@/domain/models/calculation';
import {
  NOT_APPLICABLE_TEXT,
  OUT_OF_RANGE_TEXT,
  formatCost,
  formatEnergy,
  formatPercentageChange,
  type FormattedValue,
} from '@/domain/formatting/format';
import type { AnnouncePoliteness } from '@/app/hooks';
import { useAnnouncer } from '@/hooks/use-announcer';
import { renderWithProviders } from '../support/render-with-providers';

const FORBIDDEN_WORDS = /NaN|Infinity|undefined|null/;
const OUT_OF_RANGE: GuardedNumber = {
  kind: 'outOfRange',
  limit: 'maxCostIdr',
  field: 'totalEstimatedCost',
};

afterEach(() => {
  vi.useRealTimers();
});

describe('DisplayValue (11.10–11.12)', () => {
  const cases: readonly { name: string; value: FormattedValue; text: string }[] = [
    { name: 'text', value: formatEnergy(15.6), text: '15,60 kWh' },
    { name: 'Not_Applicable', value: formatPercentageChange(null), text: NOT_APPLICABLE_TEXT },
    { name: 'out-of-range', value: formatCost(OUT_OF_RANGE), text: OUT_OF_RANGE_TEXT },
  ];

  it.each(cases)('renders the $name result as its text', ({ value, text }) => {
    const { container } = render(<DisplayValue value={value} />);
    expect(container).toHaveTextContent(text);
    expect(container.textContent).not.toMatch(FORBIDDEN_WORDS);
  });

  it('marks non-text kinds with data-kind and no hidden fallback', () => {
    const { container } = render(<DisplayValue value={formatPercentageChange(null)} />);
    expect(container.querySelector('[data-kind="notApplicable"]')).not.toBeNull();
    expect(screen.queryByText(VALUE_UNAVAILABLE_TEXT)).not.toBeInTheDocument();
  });

  it.each([
    ['NaN', formatEnergy(Number.NaN)],
    ['Infinity', formatCost(Number.POSITIVE_INFINITY)],
    ['undefined', formatCost(undefined)],
  ])('renders an error result for %s as "—" with hidden "Value unavailable"', (_name, value) => {
    expect(value.kind).toBe('error');
    const { container } = render(<DisplayValue value={value} />);
    const mark = screen.getByText('—');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText(VALUE_UNAVAILABLE_TEXT)).toHaveClass('sr-only');
    expect(container.textContent).not.toMatch(FORBIDDEN_WORDS);
  });

  it('falls back to the error rendering for an empty text result', () => {
    render(<DisplayValue value={{ kind: 'text', text: '' }} />);
    expect(screen.getByText(VALUE_UNAVAILABLE_TEXT)).toBeInTheDocument();
  });

  it('passes className through', () => {
    const { container } = render(<DisplayValue value={formatEnergy(1)} className="extra" />);
    expect(container.firstElementChild).toHaveClass('extra');
  });
});

describe('EstimateLabel, Disclaimer, DemoDataLabel and ExampleTariffNotice', () => {
  it('renders the full and short estimate label', () => {
    const { rerender } = render(<EstimateLabel />);
    expect(screen.getByText('Estimated')).toBeInTheDocument();
    rerender(<EstimateLabel variant="short" />);
    expect(screen.getByText('Est.')).toBeInTheDocument();
  });

  it('shows the three Disclaimer statements in a named, non-interactive region', () => {
    render(<Disclaimer />);
    const region = screen.getByRole('region', { name: 'Disclaimer' });
    for (const statement of [
      DISCLAIMER_ESTIMATE_STATEMENT,
      DISCLAIMER_POWER_STATEMENT,
      DISCLAIMER_SAVINGS_STATEMENT,
    ]) {
      expect(region).toHaveTextContent(statement);
    }
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the demo data label text', () => {
    render(<DemoDataLabel />);
    expect(screen.getByText(DEMO_DATA_LABEL_TEXT)).toBeInTheDocument();
  });

  it('offers "Confirm tariff" only when onConfirm is given', () => {
    const onConfirm = vi.fn();
    const { rerender } = render(<ExampleTariffNotice>Go to Settings</ExampleTariffNotice>);
    expect(screen.getByText(EXAMPLE_TARIFF_TEXT)).toBeInTheDocument();
    expect(screen.getByText('Go to Settings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm tariff' })).not.toBeInTheDocument();
    rerender(<ExampleTariffNotice onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm tariff' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('ChangeIndicator (16.8)', () => {
  it.each([
    ['Decrease', -60, 'energy'],
    ['Increase', 60, 'energy'],
    ['No visible change', -0.004, 'energy'],
    ['No visible change', 0, 'energy'],
    ['No visible change', 0.4, 'cost'],
    ['Decrease', -1000, 'cost'],
  ] as const)('names %s for %s (%s)', (name, difference, kind) => {
    render(<ChangeIndicator difference={difference} kind={kind} />);
    const icon = screen.getByRole('img', { name });
    expect(icon.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each([
    ['out-of-range', OUT_OF_RANGE],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ] as const)('renders nothing for %s', (_name, difference) => {
    const { container } = render(<ChangeIndicator difference={difference} kind="energy" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('SavingsValue (12.4, 12.6, 12.7)', () => {
  it('shows the note only together with "Estimated savings"', () => {
    const { rerender } = render(<SavingsValue saved={60} kind="energy" />);
    expect(screen.getByText('Estimated savings')).toBeInTheDocument();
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

  it('formats cost savings with the cost formatter and the note', () => {
    render(<SavingsValue saved={207900} kind="cost" />);
    expect(screen.getByText('Rp207.900')).toBeInTheDocument();
    expect(screen.getByText('Estimated savings')).toBeInTheDocument();
    expect(screen.getByText(SAVINGS_NOTE)).toBeInTheDocument();
  });

  it.each([
    ['out-of-range', OUT_OF_RANGE],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ] as const)('shows no label and no note for %s, without forbidden words', (_name, saved) => {
    const { container } = render(<SavingsValue saved={saved} kind="cost" />);
    expect(screen.queryByText(SAVINGS_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText(/Estimated (savings|increase)|No visible change/)).toBeNull();
    expect(container.textContent).not.toMatch(FORBIDDEN_WORDS);
  });
});

describe('EmptyState, ScrollRegion, PageHeading and VisuallyHidden', () => {
  it('renders the title, explanation and action of an EmptyState', () => {
    render(
      <EmptyState title="No appliances yet" action={<button type="button">Add appliance</button>}>
        Add one to start.
      </EmptyState>
    );
    expect(screen.getByText('No appliances yet')).toBeInTheDocument();
    expect(screen.getByText('Add one to start.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add appliance' })).toBeInTheDocument();
  });

  it('renders an EmptyState with only a title', () => {
    const { container } = render(<EmptyState title="Nothing here" />);
    expect(container).toHaveTextContent('Nothing here');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('makes a ScrollRegion a named, keyboard-focusable region', () => {
    render(
      <ScrollRegion label="Appliance list">
        <table>
          <tbody>
            <tr>
              <td>cell</td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    );
    const region = screen.getByRole('region', { name: 'Appliance list' });
    expect(region).toHaveAttribute('tabindex', '0');
    region.focus();
    expect(region).toHaveFocus();
  });

  it('renders one h1 with tabindex -1 that can take programmatic focus', () => {
    render(<PageHeading title="Dashboard" />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Dashboard' });
    expect(heading).toHaveAttribute('tabindex', '-1');
    heading.focus();
    expect(heading).toHaveFocus();
  });

  it('keeps VisuallyHidden text in the DOM with the sr-only class', () => {
    render(<VisuallyHidden>Only for screen readers</VisuallyHidden>);
    expect(screen.getByText('Only for screen readers')).toHaveClass('sr-only');
  });
});

describe('Banner (20.5)', () => {
  const tones: readonly (readonly [BannerTone, string])[] = [
    ['info', 'Information'],
    ['warning', 'Warning'],
    ['error', 'Error'],
    ['success', 'Success'],
  ];

  it.each(tones)('names the %s tone for assistive technology and hides the icon', (tone, name) => {
    const { container } = render(<Banner tone={tone}>Message</Banner>);
    expect(container.querySelector(`[data-tone="${tone}"]`)).not.toBeNull();
    expect(screen.getByText(`${name}:`, { exact: false })).toHaveClass('sr-only');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders no dismiss control for a persistent banner, even when onDismiss is given', () => {
    render(
      <Banner tone="warning" persistent onDismiss={vi.fn()}>
        Changes are not being saved in this browser.
      </Banner>
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders no dismiss control without onDismiss', () => {
    render(<Banner tone="info">Notice</Banner>);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders a labeled dismiss control that calls onDismiss', () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <Banner tone="info" onDismiss={onDismiss}>
        Notice
      </Banner>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    rerender(
      <Banner tone="info" onDismiss={onDismiss} dismissLabel="Dismiss backup notice">
        Notice
      </Banner>
    );
    expect(screen.getByRole('button', { name: 'Dismiss backup notice' })).toBeInTheDocument();
  });

  it('renders actions next to a persistent banner', () => {
    render(
      <Banner tone="warning" persistent actions={<button type="button">Export data</button>}>
        Not saved
      </Banner>
    );
    expect(screen.getByRole('button', { name: 'Export data' })).toBeInTheDocument();
  });

  it('is not itself a live region (announcements go through LiveAnnouncer)', () => {
    const { container } = render(<Banner tone="error">Oops</Banner>);
    expect(container.querySelector('[aria-live], [role="alert"], [role="status"]')).toBeNull();
  });
});

interface AnnounceButtonsProps {
  text: string;
}

function AnnounceButtons({ text }: AnnounceButtonsProps) {
  const announce = useAnnouncer();
  const send = (politeness: AnnouncePoliteness) => () => {
    announce(text, politeness);
  };
  return (
    <>
      <button type="button" onClick={send('polite')}>
        say polite
      </button>
      <button type="button" onClick={send('assertive')}>
        say assertive
      </button>
    </>
  );
}

function flushFrame(): void {
  act(() => {
    vi.advanceTimersByTime(50);
  });
}

describe('LiveAnnouncer (33.8)', () => {
  function setup(children: ReactNode = <AnnounceButtons text="Saved" />) {
    vi.useFakeTimers();
    render(<LiveAnnouncer>{children}</LiveAnnouncer>);
    return {
      polite: screen.getByTestId('live-polite'),
      assertive: screen.getByTestId('live-assertive'),
    };
  }

  it('mounts an empty polite status region and an empty assertive alert region', () => {
    const { polite, assertive } = setup();
    expect(polite).toHaveAttribute('role', 'status');
    expect(polite).toHaveAttribute('aria-live', 'polite');
    expect(assertive).toHaveAttribute('role', 'alert');
    expect(assertive).toHaveAttribute('aria-live', 'assertive');
    expect(polite).toBeEmptyDOMElement();
    expect(assertive).toBeEmptyDOMElement();
  });

  it('adds a message in the next frame and removes it after 5 seconds', () => {
    const { polite, assertive } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'say polite' }));
    expect(polite).toBeEmptyDOMElement();
    flushFrame();
    expect(polite).toHaveTextContent('Saved');
    expect(assertive).toBeEmptyDOMElement();
    act(() => {
      vi.advanceTimersByTime(4900);
    });
    expect(polite.querySelectorAll('p')).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(polite).toBeEmptyDOMElement();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('routes assertive messages to the assertive region only', () => {
    const { polite, assertive } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'say assertive' }));
    flushFrame();
    expect(assertive).toHaveTextContent('Saved');
    expect(polite).toBeEmptyDOMElement();
  });

  it('announces each occurrence once, including identical repeats', () => {
    const { polite } = setup();
    const trigger = screen.getByRole('button', { name: 'say polite' });
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    flushFrame();
    const first = Array.from(polite.querySelectorAll('p'));
    expect(first.map((item) => item.textContent)).toEqual(['Saved', 'Saved']);
    fireEvent.click(trigger);
    flushFrame();
    const second = Array.from(polite.querySelectorAll('p'));
    expect(second).toHaveLength(3);
    // The earlier elements are kept, not re-created: they are not announced again.
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
  });

  it('does not re-announce on a re-render of the same tree', () => {
    const { polite } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'say polite' }));
    flushFrame();
    const before = polite.querySelector('p');
    flushFrame();
    expect(polite.querySelectorAll('p')).toHaveLength(1);
    expect(polite.querySelector('p')).toBe(before);
  });

  it('never moves focus', () => {
    setup();
    const trigger = screen.getByRole('button', { name: 'say assertive' });
    trigger.focus();
    fireEvent.click(trigger);
    flushFrame();
    expect(trigger).toHaveFocus();
    expect(screen.getByTestId('live-assertive').closest('[tabindex]')).toBeNull();
  });

  it('cancels a pending frame when unmounted', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <LiveAnnouncer>
        <AnnounceButtons text="Saved" />
      </LiveAnnouncer>
    );
    fireEvent.click(screen.getByRole('button', { name: 'say polite' }));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the 5 second removal timer when unmounted', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <LiveAnnouncer>
        <AnnounceButtons text="Saved" />
      </LiveAnnouncer>
    );
    fireEvent.click(screen.getByRole('button', { name: 'say polite' }));
    flushFrame();
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('throws a clear error when useAnnouncer is used outside LiveAnnouncer', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<AnnounceButtons text="x" />)).toThrow(
      'useAnnouncer must be used inside LiveAnnouncer'
    );
    consoleError.mockRestore();
  });
});

describe('FormField and inputs (33.6)', () => {
  function renderField(error: string | null, helpText?: string) {
    return render(
      <FormField label="Power (W)" helpText={helpText} error={error} isRequired>
        {(controlProps) => <DecimalInput {...controlProps} value="" onValueChange={vi.fn()} />}
      </FormField>
    );
  }

  it('labels the input with its visible label text, including the unit', () => {
    renderField(null);
    const input = screen.getByLabelText(/Power \(W\)/);
    expect(input).toBe(screen.getByRole('textbox', { name: /Power \(W\)/ }));
    expect(screen.getByText('(required)', { exact: false })).toBeInTheDocument();
  });

  it('has no aria-describedby and no aria-invalid without help or error', () => {
    renderField(null);
    const input = screen.getByRole('textbox');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('points aria-describedby at the help text only', () => {
    renderField(null, 'Nominal power is on the label.');
    const input = screen.getByRole('textbox');
    expect(input).toHaveAccessibleDescription('Nominal power is on the label.');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('points aria-describedby at help and error, and sets aria-invalid, while an error shows', () => {
    const { rerender } = renderField('Enter a number greater than 0', 'Nominal power.');
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toHaveLength(2);
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'Nominal power.',
      'Error: Enter a number greater than 0',
    ]);
    rerender(
      <FormField label="Power (W)" helpText="Nominal power." error={null} isRequired>
        {(controlProps) => <DecimalInput {...controlProps} value="" onValueChange={vi.fn()} />}
      </FormField>
    );
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAccessibleDescription('Nominal power.');
  });

  it('treats an empty error string like no error', () => {
    renderField('');
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-invalid');
  });

  it('uses a distinct id per field', () => {
    render(
      <>
        <FormField label="One">
          {(p) => <IntegerInput {...p} value="" onValueChange={vi.fn()} />}
        </FormField>
        <FormField label="Two">
          {(p) => <IntegerInput {...p} value="" onValueChange={vi.fn()} />}
        </FormField>
      </>
    );
    expect(screen.getByLabelText('One')).not.toBe(screen.getByLabelText('Two'));
  });

  it('renders text inputs with the decimal and numeric input modes', () => {
    render(
      <>
        <DecimalInput aria-label="decimal" value="" onValueChange={vi.fn()} />
        <IntegerInput aria-label="integer" value="" onValueChange={vi.fn()} />
      </>
    );
    expect(screen.getByLabelText('decimal')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('decimal')).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByLabelText('integer')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('integer')).toHaveAttribute('inputmode', 'numeric');
  });

  it('reports the raw typed text from DecimalInput and IntegerInput', () => {
    const onDecimal = vi.fn();
    const onInteger = vi.fn();
    render(
      <>
        <DecimalInput aria-label="decimal" value="" onValueChange={onDecimal} />
        <IntegerInput aria-label="integer" value="" onValueChange={onInteger} />
      </>
    );
    fireEvent.change(screen.getByLabelText('decimal'), { target: { value: '1,5' } });
    fireEvent.change(screen.getByLabelText('integer'), { target: { value: '12abc' } });
    expect(onDecimal).toHaveBeenCalledWith('1,5');
    expect(onInteger).toHaveBeenCalledWith('12abc');
  });

  it('renders SelectInput options with an optional placeholder and reports the choice', () => {
    const onValueChange = vi.fn();
    render(
      <SelectInput
        aria-label="Category"
        value=""
        onValueChange={onValueChange}
        placeholder="Select a category"
        options={[
          { value: 'cooling', label: 'Cooling' },
          { value: 'kitchen', label: 'Kitchen' },
        ]}
      />
    );
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Select a category',
      'Cooling',
      'Kitchen',
    ]);
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'kitchen' } });
    expect(onValueChange).toHaveBeenCalledWith('kitchen');
  });

  it('keeps the SelectInput placeholder enabled and visible by default', () => {
    render(
      <SelectInput
        aria-label="Category"
        value=""
        onValueChange={vi.fn()}
        placeholder="Select a category"
        options={[{ value: 'cooling', label: 'Cooling' }]}
      />
    );
    const placeholder = screen.getByRole('option', { name: 'Select a category' });
    expect(placeholder).toBeEnabled();
    expect(placeholder).not.toHaveAttribute('hidden');
  });
  it('renders a disabled, hidden SelectInput placeholder that is still displayed when empty', () => {
    const onValueChange = vi.fn();
    render(
      <SelectInput
        aria-label="Category"
        value=""
        onValueChange={onValueChange}
        placeholder="Select a category"
        isPlaceholderHidden
        options={[{ value: 'cooling', label: 'Cooling' }]}
      />
    );
    const placeholder = screen.getByText('Select a category', { selector: 'option' });
    expect(placeholder).toBeDisabled();
    expect(placeholder).toHaveAttribute('hidden');
    expect(placeholder).toHaveValue('');
    expect(screen.getByLabelText('Category')).toHaveDisplayValue('Select a category');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'cooling' } });
    expect(onValueChange).toHaveBeenCalledWith('cooling');
  });
  it('renders SelectInput without a placeholder option when none is given', () => {
    render(
      <SelectInput
        aria-label="Category"
        value="cooling"
        onValueChange={vi.fn()}
        options={[{ value: 'cooling', label: 'Cooling' }]}
      />
    );
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('draws SelectInput without native appearance, with a hidden chevron and a forwarded ref (34.3, A-2)', () => {
    const onValueChange = vi.fn();
    const ref = createRef<HTMLSelectElement>();
    render(
      <SelectInput
        ref={ref}
        aria-label="Category"
        className="custom-token"
        value="cooling"
        onValueChange={onValueChange}
        options={[
          { value: 'cooling', label: 'Cooling' },
          { value: 'kitchen', label: 'Kitchen' },
        ]}
      />
    );
    const select = screen.getByLabelText('Category');
    expect(select).toBe(ref.current);
    expect(select).toHaveClass('appearance-none', 'pr-10', 'min-h-10', 'custom-token');
    const chevron = select.nextElementSibling;
    expect(chevron).toHaveAttribute('aria-hidden', 'true');
    expect(chevron).toHaveClass('pointer-events-none');
    expect(select.parentElement).not.toHaveClass('overflow-hidden');
    fireEvent.change(select, { target: { value: 'kitchen' } });
    expect(onValueChange).toHaveBeenCalledWith('kitchen');
  });
  it('names a Checkbox by its label and reports the new checked state', () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox label="Use example" checked={false} onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole('checkbox', { name: 'Use example' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });
});

describe('Button and IconButton (33.7)', () => {
  it('defaults Button to type=button, allows submit and ignores clicks while disabled', () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'button');
    rerender(
      <Button type="submit" onClick={onClick}>
        Save
      </Button>
    );
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'submit');
    rerender(
      <Button disabled onClick={onClick}>
        Save
      </Button>
    );
    const disabled = screen.getByRole('button', { name: 'Save' });
    expect(disabled).toBeDisabled();
    fireEvent.click(disabled);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('names an IconButton by its label and hides the icon', () => {
    render(<IconButton label="Delete AC" icon={<svg data-testid="icon" />} />);
    const button = screen.getByRole('button', { name: 'Delete AC' });
    expect(button).toHaveAttribute('type', 'button');
    expect(screen.getByTestId('icon').parentElement).toHaveAttribute('aria-hidden', 'true');
  });

  it('gives per-item IconButtons distinct accessible names', () => {
    render(
      <>
        <IconButton label="Delete AC" icon={<svg />} />
        <IconButton label="Delete Fridge" icon={<svg />} />
      </>
    );
    const names = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps a disabled IconButton from firing', () => {
    const onClick = vi.fn();
    render(<IconButton label="Delete AC" icon={<svg />} disabled onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete AC' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Modal and ConfirmDialog basics (33.5)', () => {
  it('exposes a Modal as a named modal dialog', () => {
    renderWithProviders(
      <Modal title="Edit appliance" onCancel={vi.fn()}>
        <button type="button">Inside</button>
      </Modal>
    );
    const dialog = screen.getByRole('dialog', { name: 'Edit appliance' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { level: 2, name: 'Edit appliance' })).toBeInTheDocument();
  });

  it('describes a ConfirmDialog by its message and wires confirm and cancel', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    renderWithProviders(
      <ConfirmDialog
        title="Delete AC?"
        message="This cannot be undone."
        confirmLabel="Delete"
        extraAction={<button type="button">Export data first</button>}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );
    const dialog = screen.getByRole('dialog', { name: 'Delete AC?' });
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');
    expect(screen.getByRole('button', { name: 'Export data first' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('uses a custom cancel label', () => {
    renderWithProviders(
      <ConfirmDialog
        title="Reset?"
        message="Sure?"
        confirmLabel="Reset"
        cancelLabel="Keep data"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Keep data' })).toBeInTheDocument();
  });
});
