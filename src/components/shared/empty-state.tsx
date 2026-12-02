import { Ghost } from 'lucide-react';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  /** Decorative ghost icon; chart empty states turn it off so they contain no graphic. */
  hasGhost?: boolean;
  /** The control the requirement asks for (5.3, 13.8, 15.11, 17.8, 18.9). */
  action?: ReactNode;
  children?: ReactNode;
}

export function EmptyState({ title, hasGhost = true, action, children }: EmptyStateProps) {
  return (
    <div className="card flex flex-col items-start gap-3">
      {hasGhost && <Ghost aria-hidden="true" size={28} className="text-accent" />}
      <p className="font-semibold">{title}</p>
      {children !== undefined && <div className="text-ink-muted">{children}</div>}
      {action}
    </div>
  );
}
