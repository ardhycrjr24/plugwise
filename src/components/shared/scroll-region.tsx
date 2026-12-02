import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface ScrollRegionProps {
  /** Accessible name of the region, e.g. "Appliance list". */
  label: string;
  children: ReactNode;
  className?: string;
}

/** Keyboard-focusable horizontal scroller for wide tables and charts (33.11, 34.5). */
export function ScrollRegion({ label, children, className }: ScrollRegionProps) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn('scroll-cue overflow-x-auto', className)}
    >
      {children}
    </div>
  );
}
