import type { ReactNode } from 'react';
import { Button } from './button';

export const EXAMPLE_TARIFF_TEXT =
  'This tariff is an example value and is not an official or verified tariff.';

export interface ExampleTariffNoticeProps {
  /** Present only where the "Confirm tariff" control belongs (Settings, 7.6, 7.13). */
  onConfirm?: () => void;
  /** Optional extra content, e.g. a link to Settings on the Dashboard. */
  children?: ReactNode;
}

/** Shown while `isExampleTariff` is true (7.6). The caller decides when to render it. */
export function ExampleTariffNotice({ onConfirm, children }: ExampleTariffNoticeProps) {
  return (
    <div className="text-ink-muted flex flex-wrap items-center gap-3 text-sm">
      <p className="font-medium">{EXAMPLE_TARIFF_TEXT}</p>
      {children}
      {onConfirm !== undefined && <Button onClick={onConfirm}>Confirm tariff</Button>}
    </div>
  );
}
