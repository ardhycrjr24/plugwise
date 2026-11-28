/**
 * Smoke test of the real application (Task 22.3; requirements 27.1, 27.3, 27.4, 27.7, 33.10): each
 * of the five hash routes and the not-found page renders its `h1`, its document title and the
 * navigation. Replaces the Phase 0 placeholder assertions of Task 5.1, which tested a page that no
 * longer exists.
 */
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { guardConsole } from '../support/console-guard';
import { renderApp } from '../support/render-app';
guardConsole();
const ROUTES = [
  ['#/dashboard', 'Dashboard'],
  ['#/appliances', 'Appliances'],
  ['#/simulator', 'Simulator'],
  ['#/scenarios', 'Scenarios'],
  ['#/settings', 'Settings'],
] as const;
describe('App smoke test', () => {
  it.each(ROUTES)('%s shows the %s page with its title and navigation', (hash, name) => {
    renderApp({ hash });
    expect(screen.getByRole('heading', { level: 1, name })).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(document.title).toBe(`${name} — PlugWise`);
    const navigations = screen.getAllByRole('navigation');
    expect(navigations.length).toBeGreaterThan(0);
    for (const navigation of navigations) {
      expect(within(navigation).getByRole('link', { name })).toHaveAttribute(
        'aria-current',
        'page'
      );
    }
  });
  it('shows the not-found page for an unknown hash and keeps the hash', () => {
    renderApp({ hash: '#/nothing-here' });
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    expect(document.title).toBe('Page not found — PlugWise');
    expect(screen.getByRole('link', { name: 'Go to Dashboard' })).toHaveAttribute(
      'href',
      '#/dashboard'
    );
    expect(window.location.hash).toBe('#/nothing-here');
    expect(document.body).not.toHaveTextContent('nothing-here');
    for (const navigation of screen.getAllByRole('navigation')) {
      expect(within(navigation).getAllByRole('link')).toHaveLength(5);
      expect(navigation.querySelector('[aria-current]')).toBeNull();
    }
  });
});
