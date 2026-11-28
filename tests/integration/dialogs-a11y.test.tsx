/**
 * Task 21.4: dialog, form and icon-button accessibility contracts (33.5, 33.6, 33.7, 33.12).
 *
 * What these tests can and cannot prove:
 * - jsdom does not implement `inert`. The tests assert the `inert` ATTRIBUTE on `#app-root` (set
 *   while a modal is open, restored afterwards); they do not prove that the browser keeps
 *   background content out of keyboard reach or out of the accessibility tree.
 * - jsdom does no layout. Target sizes are asserted only through the Tailwind class tokens that
 *   set them (`min-h-10`, `min-w-10`, `h-6 w-6`). Real pixel sizes and layout are verified in
 *   Playwright later.
 * - No automated accessibility rule engine runs here: the only axe package installed is
 *   `@axe-core/playwright`, which needs a real browser page, and no jsdom-compatible one
 *   (vitest-axe, jest-axe) is installed. Nothing in this file claims WCAG 2.2 AA conformance.
 */
import { StrictMode, useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Banner } from '@/components/shared/banner';
import { Button } from '@/components/shared/button';
import { Checkbox } from '@/components/shared/checkbox';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DecimalInput } from '@/components/shared/decimal-input';
import { FIELD_CONTROL_CLASS } from '@/components/shared/field-styles';
import { FormField } from '@/components/shared/form-field';
import { IconButton } from '@/components/shared/icon-button';
import { Modal } from '@/components/shared/modal';

/** The focused element; fails the test if focus is not on an element. */
function activeElement(): HTMLElement {
  const element = document.activeElement;
  if (!(element instanceof HTMLElement)) {
    throw new Error('No element has focus');
  }
  return element;
}

interface Row {
  readonly id: string;
  readonly name: string;
}

const ROWS: readonly Row[] = [
  { id: 'a', name: 'AC' },
  { id: 'b', name: 'Fridge' },
];

interface RowsHarnessProps {
  /** Render `main#main-content` around the rows (default true). */
  hasMain?: boolean;
  /** Render a page `h1` (default true). */
  hasHeading?: boolean;
  onCancel?: () => void;
}

/** A page with one Edit button per row; the dialog's Delete removes the row it was opened from. */
function RowsHarness({ hasMain = true, hasHeading = true, onCancel }: RowsHarnessProps) {
  const [rows, setRows] = useState<readonly Row[]>(ROWS);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((row) => row.id === openId);
  const list = (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>
          <button
            type="button"
            onClick={() => {
              setOpenId(row.id);
            }}
          >
            Edit {row.name}
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <StrictMode>
      <div id="app-root">
        {hasHeading && <h1>Appliances</h1>}
        {hasMain ? <main id="main-content">{list}</main> : list}
      </div>
      {open !== undefined && (
        <Modal
          title={`Edit ${open.name}`}
          onCancel={() => {
            onCancel?.();
            setOpenId(null);
          }}
        >
          <input aria-label="Name" />
          <button
            type="button"
            onClick={() => {
              setRows((current) => current.filter((row) => row.id !== open.id));
              setOpenId(null);
            }}
          >
            Delete row
          </button>
        </Modal>
      )}
    </StrictMode>
  );
}

describe('focus trap (33.5)', () => {
  it('moves focus to the first interactive element inside the dialog', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit AC' });
    expect(dialog).toContainElement(activeElement());
    expect(screen.getByLabelText('Name')).toHaveFocus();
  });

  it('wraps Tab from the last element to the first and Shift+Tab from the first to the last', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    const first = screen.getByLabelText('Name');
    const last = screen.getByRole('button', { name: 'Delete row' });
    await user.tab();
    expect(last).toHaveFocus();
    await user.tab();
    expect(first).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab({ shift: true });
    expect(first).toHaveFocus();
  });

  it('wraps Shift+Tab from the dialog container to the last element', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    const dialog = screen.getByRole('dialog');
    dialog.focus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Delete row' })).toHaveFocus();
  });

  it('pulls focus back inside when Tab is pressed while focus is outside the dialog', () => {
    render(
      <>
        <div id="app-root">
          <button type="button">Outside</button>
        </div>
        <Modal title="Trap" onCancel={vi.fn()}>
          <button type="button">One</button>
          <button type="button">Two</button>
        </Modal>
      </>
    );
    const outside = screen.getByRole('button', { name: 'Outside' });
    outside.focus();
    expect(fireEvent.keyDown(outside, { key: 'Tab' })).toBe(false);
    expect(screen.getByRole('button', { name: 'One' })).toHaveFocus();
    outside.focus();
    expect(fireEvent.keyDown(outside, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(screen.getByRole('button', { name: 'Two' })).toHaveFocus();
  });

  it('keeps focus on the dialog itself when it has no focusable content', async () => {
    const user = userEvent.setup();
    render(
      <div id="app-root">
        <Modal title="Info only" onCancel={vi.fn()}>
          <p>Nothing to press.</p>
        </Modal>
      </div>
    );
    const dialog = screen.getByRole('dialog', { name: 'Info only' });
    expect(dialog).toHaveFocus();
    await user.tab();
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(dialog).toHaveFocus();
  });

  it('ignores keys other than Tab and Escape', () => {
    const onCancel = vi.fn();
    render(
      <div id="app-root">
        <Modal title="Keys" onCancel={onCancel}>
          <button type="button">One</button>
        </Modal>
      </div>
    );
    expect(fireEvent.keyDown(activeElement(), { key: 'a' })).toBe(true);
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('Escape (33.5)', () => {
  it('cancels with the same effect as the Cancel control and prevents the default', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<RowsHarness onCancel={onCancel} />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    expect(fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' })).toBe(false);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The data (both rows) is unchanged by cancelling.
    expect(screen.getByRole('button', { name: 'Edit AC' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Fridge' })).toBeInTheDocument();
  });

  it('runs the ConfirmDialog onCancel on Escape and does not confirm', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <div id="app-root">
        <ConfirmDialog
          title="Delete AC?"
          message="Gone for good."
          confirmLabel="Delete"
          destructive
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </div>
    );
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('focus return (33.5, 33.12)', () => {
  it('returns focus to the opener after Escape', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    const opener = screen.getByRole('button', { name: 'Edit Fridge' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it('moves focus to main#main-content when the opener row was removed', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete row' }));
    expect(screen.queryByRole('button', { name: 'Edit AC' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(document.getElementById('main-content')).toHaveFocus();
    });
  });

  it('falls back to the page h1 when there is no main#main-content', async () => {
    const user = userEvent.setup();
    render(<RowsHarness hasMain={false} />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete row' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Appliances' })).toHaveFocus();
    });
  });

  it('leaves focus on neither a removed element nor a missing fallback without throwing', async () => {
    const user = userEvent.setup();
    render(<RowsHarness hasMain={false} hasHeading={false} />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete row' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement?.isConnected).toBe(true);
  });

  it('makes the fallback focusable without adding it to the Tab order', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    await user.click(screen.getByRole('button', { name: 'Delete row' }));
    await waitFor(() => {
      expect(document.getElementById('main-content')).toHaveFocus();
    });
    expect(document.getElementById('main-content')).toHaveAttribute('tabindex', '-1');
  });
});

describe('ConfirmDialog initial focus', () => {
  it('puts initial focus on Cancel for a destructive dialog', () => {
    render(
      <div id="app-root">
        <ConfirmDialog
          title="Delete AC?"
          message="This cannot be undone."
          confirmLabel="Delete"
          destructive
          extraAction={<button type="button">Export data first</button>}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      </div>
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('keeps focus inside a non-destructive dialog', () => {
    render(
      <div id="app-root">
        <ConfirmDialog
          title="Load demo data?"
          message="Replaces nothing."
          confirmLabel="Load"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      </div>
    );
    expect(screen.getByRole('dialog')).toContainElement(activeElement());
  });
});

describe('inert background (33.5, attribute level only)', () => {
  it('sets inert on #app-root while open and removes it afterwards, also under StrictMode', async () => {
    const user = userEvent.setup();
    render(<RowsHarness />);
    const appRoot = document.getElementById('app-root');
    expect(appRoot).not.toHaveAttribute('inert');
    await user.click(screen.getByRole('button', { name: 'Edit AC' }));
    expect(appRoot).toHaveAttribute('inert');
    await user.keyboard('{Escape}');
    expect(appRoot).not.toHaveAttribute('inert');
  });

  it('keeps an inert attribute that was there before the modal opened', () => {
    function Page({ isOpen }: { isOpen: boolean }) {
      return (
        <>
          <div id="app-root" inert>
            page
          </div>
          {isOpen && (
            <Modal title="Pre-inert" onCancel={vi.fn()}>
              <button type="button">Ok</button>
            </Modal>
          )}
        </>
      );
    }
    const { rerender } = render(<Page isOpen />);
    expect(document.getElementById('app-root')).toHaveAttribute('inert');
    rerender(<Page isOpen={false} />);
    expect(document.getElementById('app-root')).toHaveAttribute('inert');
  });

  it('keeps the background inert until the last nested modal closes', () => {
    function Nested({ showInner, showOuter }: { showInner: boolean; showOuter: boolean }) {
      return (
        <>
          <div id="app-root">page</div>
          {showOuter && (
            <Modal title="Outer" onCancel={vi.fn()}>
              <button type="button">Outer action</button>
            </Modal>
          )}
          {showInner && (
            <Modal title="Inner" onCancel={vi.fn()}>
              <button type="button">Inner action</button>
            </Modal>
          )}
        </>
      );
    }
    const { rerender } = render(<Nested showOuter showInner={false} />);
    const appRoot = document.getElementById('app-root');
    expect(appRoot).toHaveAttribute('inert');
    rerender(<Nested showOuter showInner />);
    expect(appRoot).toHaveAttribute('inert');
    rerender(<Nested showOuter showInner={false} />);
    expect(appRoot).toHaveAttribute('inert');
    rerender(<Nested showOuter={false} showInner={false} />);
    expect(appRoot).not.toHaveAttribute('inert');
  });
});

describe('nested modals', () => {
  interface NestedDialogsProps {
    onOuterCancel: () => void;
    onInnerCancel: () => void;
  }

  function NestedDialogs({ onOuterCancel, onInnerCancel }: NestedDialogsProps) {
    const [isInnerOpen, setIsInnerOpen] = useState(false);
    return (
      <>
        <div id="app-root">
          <h1>Page</h1>
        </div>
        <Modal title="Outer" onCancel={onOuterCancel}>
          <button
            type="button"
            onClick={() => {
              setIsInnerOpen(true);
            }}
          >
            Open inner
          </button>
          <button type="button">Outer last</button>
        </Modal>
        {isInnerOpen && (
          <Modal
            title="Inner"
            onCancel={() => {
              onInnerCancel();
              setIsInnerOpen(false);
            }}
          >
            <button type="button">Inner only</button>
          </Modal>
        )}
      </>
    );
  }

  it('lets only the innermost modal handle Tab and Escape, then returns focus to its opener', async () => {
    const user = userEvent.setup();
    const onOuterCancel = vi.fn();
    const onInnerCancel = vi.fn();
    render(<NestedDialogs onOuterCancel={onOuterCancel} onInnerCancel={onInnerCancel} />);
    const openInner = screen.getByRole('button', { name: 'Open inner' });
    expect(openInner).toHaveFocus();
    await user.click(openInner);
    expect(screen.getByRole('button', { name: 'Inner only' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Inner only' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onInnerCancel).toHaveBeenCalledTimes(1);
    expect(onOuterCancel).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(openInner).toHaveFocus();
    });
    // The outer trap is active again.
    await user.keyboard('{Escape}');
    expect(onOuterCancel).toHaveBeenCalledTimes(1);
  });
});

describe('no trapped focus after unmount', () => {
  it('stops handling Tab and Escape once the modal is gone', () => {
    const onCancel = vi.fn();
    const { rerender } = render(
      <>
        <div id="app-root">
          <button type="button">Page button</button>
        </div>
        <Modal title="Temp" onCancel={onCancel}>
          <button type="button">Inside</button>
        </Modal>
      </>
    );
    rerender(
      <div id="app-root">
        <button type="button">Page button</button>
      </div>
    );
    const pageButton = screen.getByRole('button', { name: 'Page button' });
    pageButton.focus();
    expect(fireEvent.keyDown(pageButton, { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(pageButton, { key: 'Escape' })).toBe(true);
    expect(onCancel).not.toHaveBeenCalled();
    expect(pageButton).toHaveFocus();
  });
});

interface ValidatedFormProps {
  initialError?: string | null;
}

function ValidatedForm({ initialError = null }: ValidatedFormProps) {
  const [power, setPower] = useState('');
  const [error, setError] = useState<string | null>(initialError);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setError(Number(power) > 0 ? null : 'Power must be greater than zero');
      }}
    >
      <FormField label="Power (W)" helpText="Nominal power from the label." error={error}>
        {(controlProps) => (
          <DecimalInput {...controlProps} value={power} onValueChange={setPower} />
        )}
      </FormField>
      <Button type="submit">Save</Button>
    </form>
  );
}

describe('form field wiring inside a dialog (33.6)', () => {
  it('adds and removes aria-invalid and the error description as validation changes', async () => {
    const user = userEvent.setup();
    render(
      <div id="app-root">
        <Modal title="Add appliance" onCancel={vi.fn()}>
          <ValidatedForm />
        </Modal>
      </div>
    );
    const dialog = screen.getByRole('dialog', { name: 'Add appliance' });
    const input = within(dialog).getByRole('textbox', { name: /Power \(W\)/ });
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAccessibleDescription('Nominal power from the label.');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(
      'Nominal power from the label. Error: Power must be greater than zero'
    );

    await user.type(input, '500');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAccessibleDescription('Nominal power from the label.');
  });

  it('renders the error with a visible "Error:" prefix so it is not color-only', () => {
    render(<ValidatedForm initialError="Power must be greater than zero" />);
    expect(screen.getByText('Error:')).toBeInTheDocument();
  });
});

describe('icon-button names (33.7)', () => {
  it('gives every per-item icon button a unique name containing the action and the item', () => {
    render(
      <ul>
        {ROWS.map((row) => (
          <li key={row.id}>
            <IconButton label={`Edit ${row.name}`} icon={<svg data-testid={`edit-${row.id}`} />} />
            <IconButton
              label={`Delete ${row.name}`}
              variant="destructive"
              icon={<svg data-testid={`delete-${row.id}`} />}
            />
          </li>
        ))}
      </ul>
    );
    const buttons = screen.getAllByRole('button');
    const names = buttons.map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['Edit AC', 'Delete AC', 'Edit Fridge', 'Delete Fridge']);
    expect(new Set(names).size).toBe(names.length);
    for (const button of buttons) {
      expect(button).toHaveAccessibleName(button.getAttribute('aria-label') ?? '');
      expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('names the Banner dismiss icon button', () => {
    render(
      <Banner tone="info" onDismiss={vi.fn()} dismissLabel="Dismiss backup notice">
        Backup kept
      </Banner>
    );
    const button = screen.getByRole('button', { name: 'Dismiss backup notice' });
    expect(button.querySelector('svg')?.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('interactive target size (class tokens only)', () => {
  // These are Tailwind tokens, not measured pixels. jsdom has no layout; Playwright verifies the
  // rendered size later.
  it('gives buttons, icon buttons, checkbox rows and text fields a 40 px minimum via classes', () => {
    render(
      <>
        <Button>Text</Button>
        <IconButton label="Icon" icon={<svg />} />
        <Checkbox label="Check" checked={false} onCheckedChange={vi.fn()} />
        <DecimalInput aria-label="Field" value="" onValueChange={vi.fn()} />
      </>
    );
    expect(screen.getByRole('button', { name: 'Text' })).toHaveClass('min-h-10', 'min-w-10');
    expect(screen.getByRole('button', { name: 'Icon' })).toHaveClass('min-h-10', 'min-w-10');
    expect(screen.getByRole('checkbox').closest('label')).toHaveClass('min-h-10');
    expect(screen.getByRole('checkbox')).toHaveClass('h-6', 'w-6');
    expect(screen.getByRole('textbox', { name: 'Field' })).toHaveClass('min-h-10');
    expect(FIELD_CONTROL_CLASS).toContain('min-h-10');
  });
});

describe('Modal rendered in the same first commit as #modal-root (Task 22.1)', () => {
  function FirstRender({ strict }: { strict: boolean }) {
    const [isOpen, setIsOpen] = useState(true);
    const tree = (
      <>
        <div id="app-root">
          <button type="button">Background</button>
        </div>
        <div id="modal-root" />
        {isOpen && (
          <Modal
            title="Late target"
            onCancel={() => {
              setIsOpen(false);
            }}
          >
            <button type="button">Inside</button>
          </Modal>
        )}
      </>
    );
    return strict ? <StrictMode>{tree}</StrictMode> : tree;
  }

  it.each([[false], [true]])(
    'ends up inside #modal-root with focus in the dialog (strict: %s)',
    async (strict) => {
      const user = userEvent.setup();
      render(<FirstRender strict={strict} />);
      const dialog = screen.getByRole('dialog', { name: 'Late target' });
      expect(document.getElementById('modal-root')).toContainElement(dialog);
      expect(dialog.parentElement?.parentElement).toBe(document.getElementById('modal-root'));
      expect(document.getElementById('app-root')).toHaveAttribute('inert');
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(dialog).toContainElement(activeElement());
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.getElementById('app-root')).not.toHaveAttribute('inert');
    }
  );

  it('returns focus to the opener after close', async () => {
    const user = userEvent.setup();
    function Opener() {
      const [isOpen, setIsOpen] = useState(false);
      return (
        <>
          <div id="app-root">
            <button
              type="button"
              onClick={() => {
                setIsOpen(true);
              }}
            >
              Opener
            </button>
          </div>
          <div id="modal-root" />
          {isOpen && (
            <Modal
              title="Opened"
              onCancel={() => {
                setIsOpen(false);
              }}
            >
              <button type="button">Inside</button>
            </Modal>
          )}
        </>
      );
    }
    render(
      <StrictMode>
        <Opener />
      </StrictMode>
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    await user.click(opener);
    expect(screen.getByRole('dialog')).toContainElement(activeElement());
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });
});

describe('Modal portal target (design §8.3, Task 22.1)', () => {
  it('portals into #modal-root when it exists; #app-root is inert and #modal-root is not', () => {
    // `#modal-root` must be in the DOM when the modal first renders, as when a user opens a dialog.
    const tree = (isOpen: boolean) => (
      <>
        <div id="app-root">
          <button type="button">Background</button>
          {isOpen && (
            <Modal title="Target" onCancel={vi.fn()}>
              <button type="button">Inside</button>
            </Modal>
          )}
        </div>
        <div id="modal-root" />
      </>
    );
    const { rerender } = render(tree(false));
    rerender(tree(true));
    const modalRoot = document.getElementById('modal-root');
    const appRoot = document.getElementById('app-root');
    const dialog = screen.getByRole('dialog', { name: 'Target' });
    expect(modalRoot).toContainElement(dialog);
    expect(appRoot).not.toContainElement(dialog);
    expect(appRoot).toHaveAttribute('inert');
    expect(modalRoot).not.toHaveAttribute('inert');
    expect(dialog.closest('[inert]')).toBeNull();
  });

  it('falls back to document.body when #modal-root is absent and still inerts #app-root', () => {
    render(
      <div id="app-root">
        <Modal title="Fallback" onCancel={vi.fn()}>
          <button type="button">Inside</button>
        </Modal>
      </div>
    );
    const dialog = screen.getByRole('dialog', { name: 'Fallback' });
    expect(document.getElementById('modal-root')).toBeNull();
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(document.getElementById('app-root')).toHaveAttribute('inert');
  });

  it('removes inert from #app-root after the modal closes, with #modal-root as target', () => {
    const { rerender } = render(
      <>
        <div id="app-root">
          <Modal title="Closing" onCancel={vi.fn()}>
            <button type="button">Inside</button>
          </Modal>
        </div>
        <div id="modal-root" />
      </>
    );
    rerender(
      <>
        <div id="app-root" />
        <div id="modal-root" />
      </>
    );
    expect(document.getElementById('app-root')).not.toHaveAttribute('inert');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
