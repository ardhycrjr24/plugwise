import { useId, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

export interface FieldControlProps {
  id: string;
  /** Ids of the help text and, while shown, the error; undefined when neither exists. */
  'aria-describedby': string | undefined;
  /** `true` only while an error is shown, otherwise undefined so the attribute is absent (6.13). */
  'aria-invalid': true | undefined;
}

export interface FormFieldProps {
  /** Visible label text, including the unit for numeric fields ("Power (W)"). */
  label: string;
  helpText?: ReactNode;
  /** Error message; `null`/`undefined`/empty means no error. */
  error?: string | null;
  isRequired?: boolean;
  /** Receives the ids and ARIA props to spread on the single input, select or textarea. */
  children: (controlProps: FieldControlProps) => ReactNode;
}

export function FormField({
  label,
  helpText,
  error,
  isRequired = false,
  children,
}: FormFieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const hasHelp = helpText !== undefined && helpText !== null && helpText !== '';
  const hasError = error !== undefined && error !== null && error !== '';
  const describedBy = [hasHelp ? helpId : null, hasError ? errorId : null]
    .filter((value): value is string => value !== null)
    .join(' ');

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium text-ink">
        {label}
        {isRequired && <span className="text-ink-muted"> (required)</span>}
      </label>
      {children({
        id,
        'aria-describedby': describedBy === '' ? undefined : describedBy,
        'aria-invalid': hasError ? true : undefined,
      })}
      {hasHelp && (
        <p id={helpId} className="text-sm text-ink-muted">
          {helpText}
        </p>
      )}
      {hasError && (
        <p id={errorId} className="flex items-start gap-1 text-sm font-medium text-danger">
          <AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            <span className="font-semibold">Error:</span> {error}
          </span>
        </p>
      )}
    </div>
  );
}
