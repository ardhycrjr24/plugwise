import { isCurrentRoute, type RouteMatch } from '@/app/router';
import { cn } from '@/lib/cn';
import { NAV_ITEMS } from './nav-items';

export interface PrimaryNavProps {
  match: RouteMatch;
}

/**
 * Full navigation, shown from 768 px up (34.6). Both navs stay in the DOM and CSS media queries
 * choose one, so resizing never remounts (34.8). The current page has `aria-current="page"`, a 3 px
 * amber bottom bar and weight 600, so the cue does not depend on color (27.2, design §9.1).
 */
export function PrimaryNav({ match }: PrimaryNavProps) {
  return (
    <nav aria-label="Primary" className="hidden md:block">
      <ul className="flex gap-1">
        {NAV_ITEMS.map(({ route, label, href }) => {
          const isCurrent = isCurrentRoute(match, route);
          return (
            <li key={route}>
              <a
                href={href}
                aria-current={isCurrent ? 'page' : undefined}
                // A link to the page already shown does nothing (A-53).
                onClick={isCurrent ? (event) => event.preventDefault() : undefined}
                className={cn(
                  'inline-flex min-h-10 items-center border-b-[3px] px-3 nav-hover',
                  isCurrent
                    ? 'border-primary font-semibold text-ink nav-current'
                    : 'border-transparent text-ink-muted'
                )}
              >
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
