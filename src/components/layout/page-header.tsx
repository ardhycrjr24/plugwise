import type { ReactNode, Ref } from 'react';
import { PageHeading } from '@/components/shared/page-heading';
import { cn } from '@/lib/cn';

export interface PageHeaderProps {
  /** Text of the page's single `h1`. */
  title: string;
  /** Supporting text under the title. */
  description?: ReactNode;
  /** Page-level actions, aligned right and wrapping below the title on narrow screens. */
  actions?: ReactNode;
  /** Forwarded to the `h1` so pages can move focus to it. */
  headingRef?: Ref<HTMLHeadingElement>;
  className?: string;
}

/** Title, description and actions of a page, separated from the content by a rule. */
export function PageHeader({
  title,
  description,
  actions,
  headingRef,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'border-line flex flex-wrap items-start justify-between gap-x-6 gap-y-4 border-b pb-6',
        className
      )}
    >
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
        <PageHeading ref={headingRef} title={title} />
        {description !== undefined && <p className="text-ink-muted max-w-prose">{description}</p>}
      </div>
      {Boolean(actions) && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}
