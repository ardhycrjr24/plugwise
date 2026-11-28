import { cn } from '@/lib/cn';

export interface EstimateLabelProps {
  /** `short` renders "Est." for tight table headers (12.1, 12.5). */
  variant?: 'full' | 'short';
  className?: string;
}

/** Visible text that marks a value as an estimate (12.1). */
export function EstimateLabel({ variant = 'full', className }: EstimateLabelProps) {
  return (
    <span className={cn('text-ink-muted text-sm', className)}>
      {variant === 'short' ? 'Est.' : 'Estimated'}
    </span>
  );
}
