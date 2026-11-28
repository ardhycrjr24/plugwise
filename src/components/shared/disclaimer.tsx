import { cn } from '@/lib/cn';

/** The three statements of the Disclaimer glossary entry (12.2). */
export const DISCLAIMER_ESTIMATE_STATEMENT =
  'Results are estimates based on the inputs you provide.';
export const DISCLAIMER_POWER_STATEMENT = 'Actual power draw may differ from nominal ratings.';
export const DISCLAIMER_SAVINGS_STATEMENT =
  'Estimated savings differ from actual realized savings.';

export interface DisclaimerProps {
  className?: string;
}

/** Always visible, not dismissable and not collapsible (12.2). */
export function Disclaimer({ className }: DisclaimerProps) {
  return (
    <section aria-label="Disclaimer" className={cn('text-ink-muted text-sm', className)}>
      <p>
        {DISCLAIMER_ESTIMATE_STATEMENT} {DISCLAIMER_POWER_STATEMENT} {DISCLAIMER_SAVINGS_STATEMENT}
      </p>
    </section>
  );
}
