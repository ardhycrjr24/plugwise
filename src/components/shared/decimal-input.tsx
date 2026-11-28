import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/lib/cn';

import { FIELD_CONTROL_CLASS } from './field-styles';

export interface DecimalInputProps extends Omit<
  ComponentPropsWithRef<'input'>,
  'value' | 'onChange' | 'type' | 'inputMode'
> {
  /** Raw text as typed; parsing and validation happen in the domain layer (DP-6). */
  value: string;
  onValueChange: (value: string) => void;
}

export function DecimalInput({ value, onValueChange, className, ...rest }: DecimalInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      className={cn(FIELD_CONTROL_CLASS, className)}
    />
  );
}
