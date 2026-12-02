import { Ghost } from 'lucide-react';
import { pageTitle } from '@/app/router';
import { PAGE_STACK_CLASSES } from '@/components/layout/page-container';
import { PageHeader } from '@/components/layout/page-header';
import { useDocumentTitle } from '@/hooks/use-document-title';
export const NOT_FOUND_HEADING = 'Page not found';
export const NOT_FOUND_MESSAGE =
  'This page does not exist. Check the address or go back to the Dashboard.';
/** Shown for any hash that is not one of the five routes (27.4). The unknown hash is never rendered. */
export function NotFoundPage() {
  useDocumentTitle(pageTitle({ kind: 'notFound' }));
  return (
    <div className={PAGE_STACK_CLASSES}>
      <PageHeader title={NOT_FOUND_HEADING} />
      <div className="flex flex-col items-start gap-4">
        <Ghost aria-hidden="true" size={40} className="text-accent" />
        <p>{NOT_FOUND_MESSAGE}</p>
        <a href="#/dashboard" className="text-accent underline">
          Go to Dashboard
        </a>
      </div>
    </div>
  );
}
