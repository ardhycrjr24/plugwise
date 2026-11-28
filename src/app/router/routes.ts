/**
 * Pure routing rules (design §9.1, DP-2, DP-20; requirements 27.1–27.9). No React, no browser APIs.
 */

export const ROUTES = ['dashboard', 'appliances', 'simulator', 'scenarios', 'settings'] as const;
export type RouteId = (typeof ROUTES)[number];
export type RouteMatch =
  { kind: 'page'; route: RouteId } | { kind: 'notFound' } | { kind: 'redirectToDashboard' };

/** Hash an empty, `#` or `#/` URL is replaced with (27.8). Same value `bootstrap` uses. */
export const DASHBOARD_HASH = '#/dashboard';

/** Hashes that redirect to the Dashboard (27.8). */
export const REDIRECT_SOURCE_HASHES: readonly string[] = ['', '#', '#/'];

const ROUTE_HASH_PATTERN = /^#\/([a-z]+)$/;

const PAGE_TITLES = {
  dashboard: 'Dashboard — PlugWise',
  appliances: 'Appliances — PlugWise',
  simulator: 'Simulator — PlugWise',
  scenarios: 'Scenarios — PlugWise',
  settings: 'Settings — PlugWise',
} as const satisfies Record<RouteId, string>;

export const NOT_FOUND_TITLE = 'Page not found — PlugWise';

function isRouteId(segment: string): segment is RouteId {
  return (ROUTES as readonly string[]).includes(segment);
}

/**
 * Maps a URL hash to a route. Matching is strict and case-sensitive (DP-20, A-52): anything other
 * than `#/<route>` (trailing slash, query, extra segments, missing slash, other case) is not found.
 */
export function parseHash(hash: string): RouteMatch {
  if (REDIRECT_SOURCE_HASHES.includes(hash)) return { kind: 'redirectToDashboard' }; // 27.8
  const segment = ROUTE_HASH_PATTERN.exec(hash)?.[1];
  return segment !== undefined && isRouteId(segment)
    ? { kind: 'page', route: segment }
    : { kind: 'notFound' };
}

/**
 * Document title for a match (27.7). A redirect is transient and shows the Dashboard title it is
 * about to land on. During a page error fallback the shell keeps passing the route's match, so the
 * title stays (DP-20, A-54).
 */
export function pageTitle(match: RouteMatch): string {
  switch (match.kind) {
    case 'page':
      return PAGE_TITLES[match.route];
    case 'redirectToDashboard':
      return PAGE_TITLES.dashboard;
    case 'notFound':
      return NOT_FOUND_TITLE;
  }
}

/**
 * Whether the navigation item for `route` carries `aria-current="page"` (27.2): exactly one primary
 * item on a page, none on the not-found page. During a page error fallback the match does not
 * change, so `aria-current` stays (DP-20, A-54).
 */
export function isCurrentRoute(match: RouteMatch, route: RouteId): boolean {
  return match.kind === 'page' && match.route === route;
}

/**
 * True when a transition leaves `#/simulator` (27.5, A-24). The shell's route-transition effect
 * uses it to dispatch `workingCleared`; `previous` is `null` on the first render.
 */
export function isLeavingSimulator(previous: RouteMatch | null, next: RouteMatch): boolean {
  const wasSimulator = previous?.kind === 'page' && previous.route === 'simulator';
  const isSimulator = next.kind === 'page' && next.route === 'simulator';
  return wasSimulator && !isSimulator;
}
