import { COMPARISON_UNAVAILABLE_NOTICE } from '@/pages/simulator-messages';

/**
 * Comparison area while the calculation failed (OD-20, design §8.2, §10.6). It shows no
 * simulated or Baseline-derived value, only the owner's message.
 */
export function UnavailableNotice() {
  return <p className="font-medium text-danger">{COMPARISON_UNAVAILABLE_NOTICE}</p>;
}
