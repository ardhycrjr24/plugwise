import { ChevronDown } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/lib/cn';

import { FIELD_CONTROL_CLASS } from './field-styles';

// WebKit ignores min-height on a native-appearance select (it renders 23 px), so the native arrow is
// removed and a decorative chevron replaces it. `pr-10` leaves room for the chevron; Tailwind emits
// `pr-*` after `px-*`, so it wins over FIELD_CONTROL_CLASS.
const SELECT_CONTROL_CLASS = 'peer appearance-none pr-10';
const CHEVRON_SIZE_PX = 18;

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectInputProps extends Omit<
  ComponentPropsWithRef<'select'>,
  'value' | 'onChange' | 'children'
> {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  /** Text of an extra empty-valued first option (for example "Select a category"). */
  placeholder?: string;
  /**
   * Renders the placeholder as a disabled, hidden option: it is displayed while the value is empty
   * but cannot be chosen again once another option is selected. Defaults to an enabled option.
   */
  isPlaceholderHidden?: boolean;
}

export function SelectInput({
  value,
  onValueChange,
  options,
  placeholder,
  isPlaceholderHidden = false,
  className,
  ...rest
}: SelectInputProps) {
  return (
    <div className="relative">
      <select
        {...rest}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(FIELD_CONTROL_CLASS, SELECT_CONTROL_CLASS, className)}
      >
        {placeholder !== undefined && (
          <option value="" disabled={isPlaceholderHidden} hidden={isPlaceholderHidden}>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        size={CHEVRON_SIZE_PX}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-muted peer-disabled:opacity-60"
      />
    </div>
  );
}
