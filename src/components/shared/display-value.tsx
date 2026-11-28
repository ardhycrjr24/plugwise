import type { FormattedValue } from '@/domain/formatting/format';
import { cn } from '@/lib/cn';
import { VisuallyHidden } from './visually-hidden';

export const VALUE_UNAVAILABLE_TEXT = 'Value unavailable';
const UNAVAILABLE_MARK = '—';

export interface DisplayValueProps {
  value: FormattedValue;
  className?: string;
}

/**
 * Renders a Formatter result (11.10–11.12). An `error` result shows "—" with the hidden text
 * "Value unavailable" (DP-27, A-58). A result without usable text is treated as an error, so the
 * component never prints "undefined", "null", "NaN" or "Infinity".
 */
export function DisplayValue({ value, className }: DisplayValueProps) {
  if (value.kind === 'error' || typeof value.text !== 'string' || value.text === '') {
    return (
      <span className={className}>
        <span aria-hidden="true">{UNAVAILABLE_MARK}</span>
        <VisuallyHidden>{VALUE_UNAVAILABLE_TEXT}</VisuallyHidden>
      </span>
    );
  }
  return (
    <span
      data-kind={value.kind}
      className={cn(value.kind !== 'text' && 'text-ink-muted', className)}
    >
      {value.text}
    </span>
  );
}
