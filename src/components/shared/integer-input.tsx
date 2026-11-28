import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/lib/cn';

import { FIELD_CONTROL_CLASS } from './field-styles';

export interface IntegerInputProps extends Omit<
  ComponentPropsWithRef<'input'>,
  'value' | 'onChange' | 'type' | 'inputMode'
> {
  /** Raw text as typed; parsing and validation happen in the domain layer (DP-6). */
  value: string;
  onValueChange: (value: string) => void;
}

export function IntegerInput({ value, onValueChange, className, ...rest }: IntegerInputProps) {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      className={cn(FIELD_CONTROL_CLASS, className)}
    />
  );
}
