import { useEffect, useRef } from 'react';

import type { RouteMatch } from './routes';

/** Id of the shell's `main` landmark (design §8.1, §11.2). */
export const MAIN_CONTENT_ID = 'main-content';

/**
 * Focus contract for pages: each page renders exactly one `h1` with `tabIndex={-1}` inside
 * `main#main-content`. Returns false when there is no heading yet.
 */
export function focusPageHeading(doc: Document): boolean {
  const heading = doc.getElementById(MAIN_CONTENT_ID)?.querySelector('h1') ?? null;
  if (heading === null) return false;
  heading.focus();
  return true;
}

function routeKey(match: RouteMatch): string {
  return match.kind === 'page' ? match.route : match.kind;
}

/**
 * After in-app navigation (not the initial load), moves focus to the page heading and scrolls to
 * the top (DP-20, A-37). Nothing happens on first render, when the route is unchanged (a
 * current-page link is a no-op, A-53) or while a redirect is pending.
 */
export function useRouteFocus(match: RouteMatch): void {
  // Seeded with the first route, so the initial load (and a StrictMode effect replay) is skipped.
  const previousKey = useRef(routeKey(match));
  const key = routeKey(match);
  const isRedirect = match.kind === 'redirectToDashboard';

  useEffect(() => {
    if (isRedirect || previousKey.current === key) return;
    previousKey.current = key;
    if (focusPageHeading(document)) window.scrollTo(0, 0);
  }, [key, isRedirect]);
}

/**
 * Moves focus to the page heading once, when the shell mounts after the Recovery_Screen removed
 * the control that had focus (WCAG 2.4.3, A-3). Not used on a normal start, which keeps the
 * browser's default focus. If the route is still redirecting there is no heading yet and
 * `useRouteFocus` focuses it after the redirect.
 */
export function useFocusHeadingOnMount(isEnabled: boolean): void {
  useEffect(() => {
    if (isEnabled) focusPageHeading(document);
    // The flag is fixed for the lifetime of the shell (only the locked branch passes true), so
    // this runs once.
  }, [isEnabled]);
}
