import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  /** The control the requirement asks for (5.3, 13.8, 15.11, 17.8, 18.9). */
  action?: ReactNode;
  children?: ReactNode;
}

export function EmptyState({ title, action, children }: EmptyStateProps) {
  return (
    <div className="card flex flex-col items-start gap-3">
      <p className="font-semibold">{title}</p>
      {children !== undefined && <div className="text-ink-muted">{children}</div>}
      {action}
    </div>
  );
}
