import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { classifyDifference } from '@/domain/formatting/change-labels';
import type { DifferenceKind } from '@/domain/formatting/change-labels';
import type { GuardedNumber } from '@/domain/models/calculation';

export interface ChangeIndicatorProps {
  /** simulated − baseline (D-9). */
  difference: GuardedNumber;
  kind: DifferenceKind;
}

/**
 * Direction icon decided from the displayed (rounded) value (16.8, 18.4). The icon shape is the
 * non-color cue and its accessible name states the direction. Renders nothing when the value is
 * out of range or not finite; the neighbouring `DisplayValue` carries that text.
 */
export function ChangeIndicator({ difference, kind }: ChangeIndicatorProps) {
  const direction = classifyDifference(difference, kind);
  switch (direction) {
    case 'decrease':
      return (
        <span role="img" aria-label="Decrease" className="inline-flex text-success">
          <TrendingDown aria-hidden="true" size={16} />
        </span>
      );
    case 'increase':
      return (
        <span role="img" aria-label="Increase" className="inline-flex text-danger">
          <TrendingUp aria-hidden="true" size={16} />
        </span>
      );
    case 'noVisibleChange':
      return (
        <span role="img" aria-label="No visible change" className="inline-flex text-ink-muted">
          <Minus aria-hidden="true" size={16} />
        </span>
      );
    case 'unknown':
      return null;
  }
}
