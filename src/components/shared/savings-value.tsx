import { changeLabel } from '@/domain/formatting/change-labels';
import type { ChangeLabel, DifferenceKind } from '@/domain/formatting/change-labels';
import { formatCost, formatEnergy } from '@/domain/formatting/format';
import type { GuardedNumber } from '@/domain/models/calculation';
import { DisplayValue } from './display-value';

export const SAVINGS_NOTE = 'Actual realized savings may differ from the estimate.';

const LABEL_TEXT: Record<Exclude<ChangeLabel, 'unknown'>, string> = {
  estimatedSavings: 'Estimated savings',
  estimatedIncrease: 'Estimated increase',
  noVisibleChange: 'No visible change',
};

export interface SavingsValueProps {
  /** baseline − simulated (16.11). */
  saved: GuardedNumber;
  kind: DifferenceKind;
}

/**
 * A saved value with its label (12.4, 12.6, D-23). An increase shows its absolute value and never
 * the word "savings". The note of 12.7 appears only together with "Estimated savings". Rounding is
 * done by the Formatter; this component does none.
 */
export function SavingsValue({ saved, kind }: SavingsValueProps) {
  const label = changeLabel(saved, kind);
  const shown = typeof saved === 'number' ? Math.abs(saved) : saved;
  const formatted = kind === 'energy' ? formatEnergy(shown) : formatCost(shown);
  return (
    <div className={label === 'estimatedSavings' ? 'savings-glow' : undefined}>
      <DisplayValue value={formatted} />
      {label !== 'unknown' && <span className="ml-2 text-sm">{LABEL_TEXT[label]}</span>}
      {label === 'estimatedSavings' && <p className="text-ink-muted text-sm">{SAVINGS_NOTE}</p>}
    </div>
  );
}
