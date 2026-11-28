/**
 * Baseline summary (design §3.6, §4.1, §4.2, §4.4.1; requirements 13.1–13.7, 3.5, 3.6, 10.2, 39.2,
 * 39.7; assumptions A-15, A-29; design defaults DP-8, DP-9, DP-24).
 *
 * Pure and total for inputs within the declared types (design §4.4.1, OD-07): type-valid input that
 * fails domain validation becomes a `CalcOutcome` error, never an exception. Nothing is rounded
 * (39.4). Appliance energy, tariff products and sums come from the helpers of `guards.ts`
 * and `energy.ts`; this module only validates, groups, orders and divides.
 */
import {
  APPLIANCE_CATEGORIES,
  type Appliance,
  type ApplianceCategory,
  type ApplianceId,
} from '../models/appliance';
import {
  isOutOfRange,
  type BaselineSummary,
  type CalcOutcome,
  type CategoryEstimate,
  type GuardedNumber,
  type GuardedPercentage,
  type RankedEstimate,
  type ResultField,
} from '../models/calculation';
import { validateAppliance } from '../validation';
import { checkCalculationSettings } from './calculation-settings';
import { calculateTotalEnergy, energyOf } from './energy';
import { guardEnergy, multiplyGuarded, sumGuarded, type GuardIds } from './guards';
import { compareApplianceRank, compareCategoryRank, type CategoryKey } from './ordering';

const PERCENT_FACTOR = 100;

/** A valid Appliance with its unrounded energy (the ordering key) and its guarded energy. */
interface EnergyEntry {
  readonly id: ApplianceId;
  readonly name: string;
  readonly category: ApplianceCategory;
  /** Unrounded Appliance_Energy; the sort key. At most 43,920,000 kWh for a valid Appliance (6.15). */
  readonly energyKwh: number;
  readonly energy: GuardedNumber;
}

/** A category total with its unrounded value as the sort key (the guarded total may be OOR). */
interface CategoryEntry extends CategoryKey {
  readonly energy: GuardedNumber;
}

function toEnergyEntry(appliance: Appliance): EnergyEntry {
  const energyKwh = energyOf(appliance);
  return {
    id: appliance.id,
    name: appliance.name,
    category: appliance.category,
    energyKwh,
    energy: guardEnergy(energyKwh, 'applianceEnergyKwh', { applianceId: appliance.id }),
  };
}

/**
 * Identifies an out-of-range cost with its Appliance (OD-01, 39.2). `multiplyGuarded` keeps its
 * signature and only forwards an id that the energy already carried, so a cost that exceeds
 * `MAX_COST_IDR` gets its `applianceId` here.
 */
function withApplianceId(cost: GuardedNumber, applianceId: ApplianceId): GuardedNumber {
  return isOutOfRange(cost) ? { ...cost, applianceId } : cost;
}

/**
 * Share of a part in its total in percentage points (13.7, 14.2, DP-24).
 *
 * Formula: `(part / total) × 100`, unrounded. An out-of-range part, then an out-of-range total,
 * gives an `OutOfRangeResult` for `field` with that operand's limit (39.7). A zero total gives
 * `null` ("not applicable") without dividing.
 *
 * No `percentageNotFinite` guard is needed: every part is a term of its total (all terms are ≥ 0
 * and floating-point addition and multiplication by a tariff ≥ 0 are monotone), so
 * `0 ≤ part / total ≤ 1` and the quotient is always finite.
 */
function shareOf(
  part: GuardedNumber,
  total: GuardedNumber,
  field: ResultField,
  ids: GuardIds
): GuardedPercentage {
  if (isOutOfRange(part)) {
    return { kind: 'outOfRange', field, limit: part.limit, ...ids };
  }
  if (isOutOfRange(total)) {
    return { kind: 'outOfRange', field, limit: total.limit, ...ids };
  }
  if (total === 0) {
    return null;
  }
  return (part / total) * PERCENT_FACTOR;
}

/**
 * Category totals of the non-empty categories only (13.7, 3.6), ordered by energy descending and
 * then by the canonical category order (DP-8). Each total sums its Appliances' energies left to
 * right in list order, like the total energy (39.7).
 */
function buildCategoryEntries(entries: readonly EnergyEntry[]): CategoryEntry[] {
  const categoryEntries: CategoryEntry[] = [];
  for (const category of APPLIANCE_CATEGORIES) {
    const members = entries.filter((entry) => entry.category === category);
    if (members.length > 0) {
      const sum = sumGuarded(
        members.map((member) => member.energy),
        'categoryEnergyKwh',
        guardEnergy
      );
      categoryEntries.push({
        category,
        // Same left-to-right order as `sumGuarded`, so this equals the guarded sum whenever that is a number.
        energyKwh: members.reduce((total, member) => total + member.energyKwh, 0),
        energy: isOutOfRange(sum) ? { ...sum, category } : sum,
      });
    }
  }
  return categoryEntries.sort(compareCategoryRank);
}

/**
 * Baseline summary of the stored Appliances (13.1–13.7, 3.5).
 *
 * - `applianceCount` counts records, not `quantity` (13.3, A-29).
 * - `totalEnergyKwh` is `Σ Appliance_Energy` (9.2); `totalEstimatedCost` is
 *   `totalEnergyKwh × tariffPerKwh` of the unrounded total (10.2, not a sum of parts).
 * - `ranking` lists every Appliance once, by energy descending, then `name` and `id` ascending by
 *   code unit (13.5, 13.6, A-15, DP-9), with 1-based ranks. Its `estimatedCost` is
 *   `energyKwh × tariffPerKwh`; a cost above `MAX_COST_IDR` is an `OutOfRangeResult` that carries
 *   the `applianceId` (OD-01). Its `costSharePercent` is `(cost / totalCost) × 100`, or `null`
 *   when the total cost is 0 (DP-24).
 * - `highestConsumer` is the first ranking entry, or `null` for an empty list (13.4, 13.8).
 * - `categories` lists only categories with at least one Appliance (13.7, 3.6), by energy
 *   descending then canonical order (DP-8), each with `(categoryEnergy / totalEnergy) × 100`.
 *
 * `settings` is checked first (`invalidSettings`), then every Appliance (`invalidAppliances`,
 * keyed like `calculateTotalEnergy`, never a partial result) (OD-03).
 *
 * @param appliances - any values; usually the stored Appliances
 * @param settings - any value; usually the stored Electricity_Settings
 */
export function buildBaselineSummary(
  appliances: readonly unknown[],
  settings: unknown
): CalcOutcome<BaselineSummary> {
  const checkedSettings = checkCalculationSettings(settings);
  if (!checkedSettings.ok) {
    return { ok: false, error: { kind: 'invalidSettings', errors: checkedSettings.errors } };
  }
  const { tariffPerKwh, billingPeriodDays } = checkedSettings.value;
  const entries: EnergyEntry[] = [];
  for (const candidate of appliances) {
    const checked = validateAppliance(candidate, { billingPeriodDays });
    if (checked.isValid) {
      entries.push(toEnergyEntry(checked.value));
    }
  }
  // Validates every entry again and builds the one `invalidAppliances` error exactly like the
  // Energy_Calculator (no partial result, OD-02); on success it is also the total energy (9.2).
  const totalEnergy = calculateTotalEnergy(appliances, billingPeriodDays);
  if (!totalEnergy.ok) {
    return totalEnergy;
  }
  const totalEstimatedCost = multiplyGuarded(totalEnergy.value, tariffPerKwh, 'totalEstimatedCost');

  const ranking: RankedEstimate[] = [...entries].sort(compareApplianceRank).map((entry, index) => {
    const estimatedCost = withApplianceId(
      multiplyGuarded(entry.energy, tariffPerKwh, 'applianceEstimatedCost'),
      entry.id
    );
    return {
      applianceId: entry.id,
      name: entry.name,
      category: entry.category,
      energyKwh: entry.energy,
      estimatedCost,
      rank: index + 1,
      costSharePercent: shareOf(estimatedCost, totalEstimatedCost, 'costSharePercent', {
        applianceId: entry.id,
      }),
    };
  });

  const categories: CategoryEstimate[] = buildCategoryEntries(entries).map((entry) => ({
    category: entry.category,
    energyKwh: entry.energy,
    sharePercent: shareOf(entry.energy, totalEnergy.value, 'categorySharePercent', {
      category: entry.category,
    }),
  }));

  return {
    ok: true,
    value: {
      applianceCount: entries.length,
      totalEnergyKwh: totalEnergy.value,
      totalEstimatedCost,
      ranking,
      highestConsumer: ranking[0] ?? null,
      categories,
    },
  };
}
