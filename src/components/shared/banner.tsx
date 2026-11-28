import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { IconButton } from './icon-button';
import { VisuallyHidden } from './visually-hidden';

export type BannerTone = 'info' | 'warning' | 'error' | 'success';

const toneStyles = {
  info: { border: 'border-accent', text: 'text-accent', name: 'Information', Icon: Info },
  warning: { border: 'border-primary', text: 'text-primary', name: 'Warning', Icon: AlertTriangle },
  error: { border: 'border-danger', text: 'text-danger', name: 'Error', Icon: OctagonAlert },
  success: { border: 'border-success', text: 'text-success', name: 'Success', Icon: CheckCircle2 },
} as const;

export interface BannerProps {
  tone: BannerTone;
  children: ReactNode;
  actions?: ReactNode;
  /** A persistent banner has no dismiss control (20.5). */
  persistent?: boolean;
  /** Required for a dismiss control to appear on a non-persistent banner. */
  onDismiss?: () => void;
  dismissLabel?: string;
}

/** Announcements go through `LiveAnnouncer`; the banner itself is not a live region. */
export function Banner({
  tone,
  children,
  actions,
  persistent = false,
  onDismiss,
  dismissLabel = 'Dismiss message',
}: BannerProps) {
  const { border, text, name, Icon } = toneStyles[tone];
  const isDismissible = !persistent && onDismiss !== undefined;
  return (
    <div
      data-tone={tone}
      className={cn('bg-surface-1 flex items-start gap-3 rounded-lg border-l-4 p-3', border)}
    >
      <span className={cn('mt-0.5 inline-flex', text)}>
        <Icon aria-hidden="true" size={20} />
        <VisuallyHidden>{name}: </VisuallyHidden>
      </span>
      <div className="min-w-0 flex-1">
        <div>{children}</div>
        {actions !== undefined && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
      </div>
      {isDismissible && (
        <IconButton label={dismissLabel} icon={<X size={16} />} onClick={onDismiss} />
      )}
    </div>
  );
}
