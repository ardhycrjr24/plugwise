import { useRef } from 'react';

import { isCurrentRoute, type RouteMatch } from '@/app/router';
import { useKeepFocusClearOfCompactNav } from '@/hooks/use-keep-focus-clear-of-compact-nav';
import { cn } from '@/lib/cn';
import { NAV_ITEMS } from './nav-items';

export interface CompactNavProps {
  match: RouteMatch;
}

/**
 * Fixed bottom bar below 768 px (34.2): five labelled icon links, one activation per page. Its
 * height is the `--compact-nav-height` token that `main` pads and `html` scroll-pads by, so a
 * focused or last element is never hidden behind it (33.4). The accessible name differs from
 * `PrimaryNav` because both exist in the DOM; CSS hides the one that does not apply.
 */
export function CompactNav({ match }: CompactNavProps) {
  const navRef = useRef<HTMLElement>(null);
  useKeepFocusClearOfCompactNav(navRef);
  return (
    <nav
      ref={navRef}
      aria-label="Primary (compact)"
      className="fixed inset-x-0 bottom-0 z-40 h-(--compact-nav-height) border-t border-accent bg-surface-1 md:hidden"
    >
      <ul className="flex h-full">
        {NAV_ITEMS.map(({ route, label, href, Icon }) => {
          const isCurrent = isCurrentRoute(match, route);
          return (
            <li key={route} className="min-w-0 flex-1">
              <a
                href={href}
                aria-current={isCurrent ? 'page' : undefined}
                onClick={isCurrent ? (event) => event.preventDefault() : undefined}
                className={cn(
                  'flex h-full flex-col items-center justify-center gap-0.5 border-b-[3px] px-0 text-xs tracking-tight nav-hover',
                  isCurrent
                    ? 'border-primary font-semibold text-ink nav-current'
                    : 'border-transparent text-ink-muted'
                )}
              >
                <Icon aria-hidden="true" size={20} />
                <span className="max-w-full truncate">{label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
