import type { Ref } from 'react';
import { cn } from '@/lib/cn';

export interface PageHeadingProps {
  title: string;
  className?: string;
  ref?: Ref<HTMLHeadingElement>;
}

/**
 * The page's single `h1`. `tabIndex={-1}` lets `useRouteFocus` move focus here after navigation.
 */
export function PageHeading({ title, className, ref }: PageHeadingProps) {
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      className={cn('text-2xl font-semibold tracking-tight md:text-3xl', className)}
    >
      {title}
    </h1>
  );
}
