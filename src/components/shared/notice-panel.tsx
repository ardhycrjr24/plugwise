import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface NoticePanelProps {
  children: ReactNode;
  className?: string;
}

/** Groups the notices of a page (sample data, example tariff, Disclaimer) in one callout. */
export function NoticePanel({ children, className }: NoticePanelProps) {
  return (
    <div
      className={cn(
        'bg-surface-1 border-line flex flex-col gap-3 rounded-lg border border-l-4 border-l-accent px-4 py-3 text-sm',
        className
      )}
    >
      {children}
    </div>
  );
}
