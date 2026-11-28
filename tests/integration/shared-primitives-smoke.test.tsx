/**
 * Smoke test for the Task 21.1 shared primitives (modal, confirm dialog, form primitives, focus
 * hooks). Task 21.4 adds the full suite (dialogs-a11y, shared-components, error-boundary).
 */
import { StrictMode, useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Button } from '@/components/shared/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DecimalInput } from '@/components/shared/decimal-input';
import { FormField } from '@/components/shared/form-field';
import { IconButton } from '@/components/shared/icon-button';
import { IntegerInput } from '@/components/shared/integer-input';
import { Modal } from '@/components/shared/modal';
import { useDocumentTitle } from '@/hooks/use-document-title';

interface HarnessProps {
  removeOpenerOnOpen?: boolean;
  onCancel?: () => void;
}

function Harness({ removeOpenerOnOpen = false, onCancel }: HarnessProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hasOpener, setHasOpener] = useState(true);
  return (
    <StrictMode>
      <div id="app-root">
        <h1>Page</h1>
        <main id="main-content">
          {hasOpener && (
            <button
              type="button"
              onClick={() => {
                setIsOpen(true);
              }}
            >
              Open
            </button>
          )}
        </main>
      </div>
      {isOpen && (
        <Modal
          title="Edit thing"
          onCancel={() => {
            onCancel?.();
            setIsOpen(false);
          }}
        >
          <input aria-label="First" />
          <button
            type="button"
            onClick={() => {
              if (removeOpenerOnOpen) {
                setHasOpener(false);
              }
              setIsOpen(false);
            }}
          >
            Last
          </button>
        </Modal>
      )}
    </StrictMode>
  );
}

describe('Modal', () => {
  it('exposes a named modal dialog and makes #app-root inert only while open', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const appRoot = document.getElementById('app-root');
    expect(appRoot).not.toHaveAttribute('inert');

    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit thing' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(appRoot).toHaveAttribute('inert');
    expect(screen.getByLabelText('First')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Last' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(appRoot).not.toHaveAttribute('inert');
  });

  it('wraps Tab and Shift+Tab and cancels on Escape', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<Harness onCancel={onCancel} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    await user.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('First')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('returns focus to the opener, or to main#main-content when the opener is gone', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
    });
    unmount();

    render(<Harness removeOpenerOnOpen />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Last' }));
    await waitFor(() => {
      expect(document.getElementById('main-content')).toHaveFocus();
    });
  });

  it('reports a missing #app-root without throwing', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <Modal title="Lonely" onCancel={() => undefined}>
        <button type="button">Ok</button>
      </Modal>
    );
    expect(screen.getByRole('dialog', { name: 'Lonely' })).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});

describe('ConfirmDialog', () => {
  it('focuses Cancel first when destructive and Escape cancels', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        title="Delete AC"
        message="This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => undefined}
        onCancel={onCancel}
      />
    );
    expect(screen.getByRole('dialog', { name: 'Delete AC' })).toHaveAccessibleDescription(
      'This cannot be undone.'
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('form primitives', () => {
  it('wires aria-describedby and aria-invalid in FormField', () => {
    const { rerender } = render(
      <FormField label="Power (W)" helpText="Nominal rating" error="Enter a number">
        {(controlProps) => (
          <DecimalInput {...controlProps} value="" onValueChange={() => undefined} />
        )}
      </FormField>
    );
    const input = screen.getByLabelText('Power (W)');
    expect(input).toHaveAccessibleDescription('Nominal rating Error: Enter a number');
    expect(input).toHaveAttribute('aria-invalid', 'true');

    rerender(
      <FormField label="Power (W)" helpText="Nominal rating">
        {(controlProps) => (
          <DecimalInput {...controlProps} value="" onValueChange={() => undefined} />
        )}
      </FormField>
    );
    expect(input).toHaveAccessibleDescription('Nominal rating');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('renders text inputs with the right inputMode', () => {
    render(
      <>
        <DecimalInput aria-label="Decimal" value="1,5" onValueChange={() => undefined} />
        <IntegerInput aria-label="Integer" value="3" onValueChange={() => undefined} />
      </>
    );
    expect(screen.getByLabelText('Decimal')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Decimal')).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByLabelText('Decimal')).toHaveValue('1,5');
    expect(screen.getByLabelText('Integer')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Integer')).toHaveAttribute('inputmode', 'numeric');
  });

  it('names an IconButton by its label and defaults Button to type=button', () => {
    render(
      <>
        <IconButton label="Delete AC" icon={<svg />} />
        <Button>Save</Button>
      </>
    );
    expect(screen.getByRole('button', { name: 'Delete AC' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'button');
  });
});

describe('useDocumentTitle', () => {
  function Titled() {
    useDocumentTitle('Dashboard — PlugWise');
    return null;
  }

  it('sets the title and restores the previous one on unmount', () => {
    document.title = 'Before';
    const { unmount } = render(<Titled />);
    expect(document.title).toBe('Dashboard — PlugWise');
    unmount();
    expect(document.title).toBe('Before');
  });
});
