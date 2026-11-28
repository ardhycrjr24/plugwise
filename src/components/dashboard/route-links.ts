import type { RouteId } from '@/app/router';
import { NAV_ITEMS } from '@/components/layout/nav-items';

/** Hash of a primary page, taken from the navigation items so links and routes cannot drift. */
export function hrefForRoute(route: RouteId): string {
  const item = NAV_ITEMS.find((candidate) => candidate.route === route);
  return item?.href ?? '#/dashboard';
}

/** A link that looks like `Button` (same sizing and tokens). */
export const LINK_BUTTON_CLASSES =
  'inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-md border border-line-strong bg-surface-2 px-4 py-2 font-medium text-ink hover:bg-surface-1';
export const PRIMARY_LINK_BUTTON_CLASSES =
  'inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 font-medium text-on-primary hover:brightness-110';
