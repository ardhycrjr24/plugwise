import type { ComponentPropsWithRef, ReactNode } from 'react';

import { cn } from '@/lib/cn';

import type { ButtonVariant } from './button';

export interface IconButtonProps extends Omit<
  ComponentPropsWithRef<'button'>,
  'children' | 'aria-label' | 'aria-labelledby'
> {
  /** Accessible name stating the action and, for per-item controls, the item ("Delete AC"). */
  label: string;
  /** The icon element; it is hidden from assistive technology because `label` names the button. */
  icon: ReactNode;
  variant?: Extract<ButtonVariant, 'secondary' | 'destructive' | 'ghost'>;
}

const variantClasses = {
  secondary: 'border border-line-strong bg-surface-2 text-ink hover:bg-surface-1',
  destructive: 'bg-danger text-surface-0 hover:brightness-110',
  ghost: 'text-ink hover:bg-surface-2',
} as const;

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  type = 'button',
  className,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cn(
        'inline-flex min-h-10 min-w-10 items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-60',
        variantClasses[variant],
        className
      )}
      {...rest}
    >
      <span aria-hidden="true" className="inline-flex">
        {icon}
      </span>
    </button>
  );
}
