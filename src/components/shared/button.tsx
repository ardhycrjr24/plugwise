import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/lib/cn';

export type ButtonVariant =
  'primary' | 'secondary' | 'destructive' | 'outlineDestructive' | 'ghost';

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:brightness-110',
  secondary: 'border border-line-strong bg-surface-2 text-ink hover:bg-surface-1',
  destructive: 'bg-danger text-surface-0 hover:brightness-110',
  outlineDestructive: 'border border-danger bg-surface-1 text-danger hover:bg-surface-2',
  ghost: 'text-ink hover:bg-surface-2',
};

export function Button({
  variant = 'secondary',
  type = 'button',
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-md px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-60',
        variantClasses[variant],
        className
      )}
      {...rest}
    />
  );
}
