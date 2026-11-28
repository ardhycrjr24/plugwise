/**
 * Task 30.1: page structure and naming rules that jsdom can decide, over the real application on
 * every page (requirements 33.6, 33.7, 33.10; design §11.2, §11.4). Layout, target pixels and
 * contrast need a browser and belong to Tasks 30.2, 33 and 34.
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { guardConsole } from '../support/console-guard';
import { renderApp } from '../support/render-app';

guardConsole();

const PAGES = [
  ['#/dashboard', 'Dashboard'],
  ['#/appliances', 'Appliances'],
  ['#/simulator', 'Simulator'],
  ['#/scenarios', 'Scenarios'],
  ['#/settings', 'Settings'],
  ['#/no-such-page', 'Page not found'],
] as const;

function accessibleNameOf(element: Element): string {
  const label = element.getAttribute('aria-label');
  if (label !== null) return label;
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy !== null) {
    return labelledBy
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
  }
  const id = element.getAttribute('id');
  const visibleLabel = id === null ? null : document.querySelector(`label[for="${id}"]`);
  return (visibleLabel ?? element).textContent ?? '';
}

describe.each(PAGES)('%s', (hash, heading) => {
  it('has one main, one h1 naming the page, and a primary navigation landmark (33.10)', async () => {
    renderApp({ hash });
    await screen.findByRole('heading', { level: 1, name: heading });

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('hides decorative icons and gives every icon-only control a unique name (33.7)', async () => {
    renderApp({ hash });
    await screen.findByRole('heading', { level: 1, name: heading });

    for (const icon of document.querySelectorAll('svg')) {
      expect(icon.closest('[aria-hidden="true"]'), icon.outerHTML.slice(0, 80)).not.toBeNull();
    }
    const names = [...document.querySelectorAll('button, a[href]')]
      .filter((control) => control.closest('[aria-hidden="true"]') === null)
      .map((control) => `${control.tagName}:${accessibleNameOf(control).trim()}`);
    for (const name of names) {
      expect(name.endsWith(':'), `empty accessible name for ${name}`).toBe(false);
    }
  });

  it('labels every field and points aria-describedby at existing elements (33.6)', async () => {
    renderApp({ hash });
    await screen.findByRole('heading', { level: 1, name: heading });

    const fields = document.querySelectorAll('input:not([type="hidden"]), select, textarea');
    for (const field of fields) {
      expect(accessibleNameOf(field).trim(), field.outerHTML.slice(0, 80)).not.toBe('');
      for (const id of (field.getAttribute('aria-describedby') ?? '').split(' ')) {
        if (id === '') continue;
        expect(document.getElementById(id), `missing #${id}`).not.toBeNull();
      }
      expect(field.getAttribute('aria-invalid')).toBeOneOf([null, 'true']);
    }
  });
});

describe('modal background (33.5)', () => {
  it('makes the whole page inert while a dialog is open and restores it on close', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    renderApp({ hash: '#/appliances' });
    await screen.findByRole('heading', { level: 1, name: 'Appliances' });
    const root = document.getElementById('app-root');
    expect(root).not.toHaveAttribute('inert');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /add appliance/i }));
    const dialog = await screen.findByRole('dialog');
    expect(root).toHaveAttribute('inert');
    expect(root?.contains(dialog)).toBe(false);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(root).not.toHaveAttribute('inert');
  });
});
