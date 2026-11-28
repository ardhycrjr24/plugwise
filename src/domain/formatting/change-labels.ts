import { isOutOfRange } from '../models/calculation';
import type { GuardedNumber } from '../models/calculation';

import { COST_FORMAT_OPTIONS, ENERGY_FORMAT_OPTIONS, FORMAT_LOCALE } from './format';

/**
 * Difference classification and change labels decided from the displayed (rounded) value
 * (12.4, 12.6, 16.8, 18.4, 11.9, D-23; design §4.6.1, §5.5).
 *
 * The sign probes reuse the Formatter's exported locale and option constants and replace only
 * `signDisplay`, so rounding comes from the same `Intl` configuration and there is no second
 * rounding implementation.
 *
 * The display text of the labels ("Estimated savings", "Estimated increase", "No visible change")
 * belongs to the UI; these functions only return identifiers.
 */

/** Which Display_Precision decides the rounding. Energy and cost are decided independently. */
export type DifferenceKind = 'energy' | 'cost';
export type DifferenceDirection = 'decrease' | 'increase' | 'noVisibleChange' | 'unknown';
export type ChangeLabel = 'estimatedSavings' | 'estimatedIncrease' | 'noVisibleChange' | 'unknown';

type DisplayedSign = 'minus' | 'plus' | 'none';

const energySignProbe = new Intl.NumberFormat(FORMAT_LOCALE, {
  ...ENERGY_FORMAT_OPTIONS,
  signDisplay: 'exceptZero',
});
const costSignProbe = new Intl.NumberFormat(FORMAT_LOCALE, {
  ...COST_FORMAT_OPTIONS,
  signDisplay: 'exceptZero',
});

/**
 * Sign of the value as it would be displayed. With `exceptZero`, a sign part exists exactly when
 * the value does not round to zero at the kind's precision. Returns `null` for input that is not a
 * finite number (including an Out_Of_Range_Result).
 */
function displayedSign(value: GuardedNumber, kind: DifferenceKind): DisplayedSign | null {
  if (isOutOfRange(value) || typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const probe = kind === 'energy' ? energySignProbe : costSignProbe;
  const parts = probe.formatToParts(value);
  if (parts.some((part) => part.type === 'minusSign')) {
    return 'minus';
  }
  if (parts.some((part) => part.type === 'plusSign')) {
    return 'plus';
  }
  return 'none';
}

/**
 * Direction of a difference (16.8, 18.4, 11.9, D-23). `difference` is simulated − baseline (D-9):
 * a displayed minus sign is a decrease, a plus sign an increase, a value that displays as zero
 * (including exact 0 and `-0`) is `noVisibleChange`. Out-of-range or non-finite input is `unknown`.
 */
export function classifyDifference(
  difference: GuardedNumber,
  kind: DifferenceKind
): DifferenceDirection {
  switch (displayedSign(difference, kind)) {
    case 'minus':
      return 'decrease';
    case 'plus':
      return 'increase';
    case 'none':
      return 'noVisibleChange';
    default:
      return 'unknown';
  }
}

/**
 * Label of a saved value (12.4, 12.6, 11.9, D-23). `saved` is baseline − simulated, exactly
 * −difference (16.11): a displayed plus sign is `estimatedSavings`, a minus sign
 * `estimatedIncrease`, a value that displays as zero `noVisibleChange`. Out-of-range or
 * non-finite input is `unknown`.
 */
export function changeLabel(saved: GuardedNumber, kind: DifferenceKind): ChangeLabel {
  switch (displayedSign(saved, kind)) {
    case 'plus':
      return 'estimatedSavings';
    case 'minus':
      return 'estimatedIncrease';
    case 'none':
      return 'noVisibleChange';
    default:
      return 'unknown';
  }
}
