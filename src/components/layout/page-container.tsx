import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

/**
 * The one content column of the application (design §8.1). `max-w-300` is 75rem (1200 px) and
 * includes the horizontal padding (border-box), so the content area is at most 1136 px wide on
 * large screens. Padding steps: 16 px below 768 px, 24 px from `md`, 32 px from `lg`.
 *
 * Spacing scale used by the pages (Tailwind steps): 2 = 8 px compact elements, 3 = 12 px related
 * controls, 4 = 16 px card and grid gaps, 6 = 24 px card padding and subsections, 8 = 32 px between
 * major sections (`PAGE_STACK_CLASSES`), 10-12 = 40-48 px at the top and bottom of the page.
 */
export const PAGE_CONTAINER_CLASSES = 'mx-auto w-full max-w-300 px-4 md:px-6 lg:px-8';

/** Vertical rhythm of a page: 32 px between the header, notices and every major section. */
export const PAGE_STACK_CLASSES = 'flex min-w-0 flex-col gap-8';

export interface PageContainerProps extends HTMLAttributes<HTMLElement> {
  /** Element to render; `section` is for regions that carry their own label. */
  as?: 'div' | 'section';
}

/** Centres its children in the content column. Header, banners and `main` all use it. */
export function PageContainer({
  as: Tag = 'div',
  className,
  children,
  ...rest
}: PageContainerProps) {
  return (
    <Tag data-page-container="" className={cn(PAGE_CONTAINER_CLASSES, className)} {...rest}>
      {children}
    </Tag>
  );
}
