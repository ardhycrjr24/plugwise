/**
 * Deterministic ordering of Appliances and categories (design §4.1, §8.5; requirements 13.5, 13.6,
 * 13.7, 14.1, 14.3; assumption A-15; design defaults DP-8 and DP-9).
 *
 * Comparators are pure and total for inputs within their declared types (design §4.4.1, OD-07).
 * Ties use exact equality of the unrounded energy (DP-9), never a tolerance, so the order does not
 * depend on display rounding.
 */
import {
  APPLIANCE_CATEGORIES,
  type ApplianceCategory,
  type ApplianceId,
} from '../models/appliance';
import type { Scenario } from '../models/scenario';

/** What the ranking order looks at. `energyKwh` is the unrounded Appliance_Energy. */
export interface RankingKey {
  readonly id: ApplianceId;
  readonly name: string;
  readonly energyKwh: number;
}

/** What the category order looks at. `energyKwh` is the unrounded category total. */
export interface CategoryKey {
  readonly category: ApplianceCategory;
  readonly energyKwh: number;
}

/** What the Scenario list order looks at (DP-8). */
export type ScenarioRecencyKey = Pick<Scenario, 'id' | 'createdAt'>;
/**
 * Plain `<` / `>` on strings compares UTF-16 code units. `localeCompare` is avoided on purpose:
 * its result depends on the browser's locale and ICU version (DP-9, A-28).
 */
function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

/**
 * Ranking order of 13.5 and 13.6: energy descending, then `name` ascending by code unit, then `id`
 * ascending by code unit. Returns a negative number when `left` ranks first.
 *
 * @param left - first Appliance key
 * @param right - second Appliance key
 */
export function compareApplianceRank(left: RankingKey, right: RankingKey): number {
  if (left.energyKwh !== right.energyKwh) {
    return left.energyKwh > right.energyKwh ? -1 : 1;
  }
  const byName = compareCodeUnits(left.name, right.name);
  return byName !== 0 ? byName : compareCodeUnits(left.id, right.id);
}

/**
 * Category order of 13.7 and 14.3 (DP-8): category energy descending, ties in the canonical order
 * of `APPLIANCE_CATEGORIES`. Returns a negative number when `left` comes first.
 *
 * @param left - first category key
 * @param right - second category key
 */
export function compareCategoryRank(left: CategoryKey, right: CategoryKey): number {
  if (left.energyKwh !== right.energyKwh) {
    return left.energyKwh > right.energyKwh ? -1 : 1;
  }
  return APPLIANCE_CATEGORIES.indexOf(left.category) - APPLIANCE_CATEGORIES.indexOf(right.category);
}

/**
 * Scenario list order (DP-8, A-22; 17.7): `createdAt` descending (newest first), ties by `id`
 * ascending by code unit. `createdAt` strings are compared as stored: they are UTC "Z" ISO 8601
 * timestamps of equal shape (22.3), so code-unit order equals chronological order. Returns a
 * negative number when `left` is listed first.
 *
 * @param left - first Scenario key
 * @param right - second Scenario key
 */
export function compareScenarioRecency(
  left: ScenarioRecencyKey,
  right: ScenarioRecencyKey
): number {
  const byCreatedAt = compareCodeUnits(right.createdAt, left.createdAt);
  return byCreatedAt !== 0 ? byCreatedAt : compareCodeUnits(left.id, right.id);
}
