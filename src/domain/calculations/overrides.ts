/**
 * Applying overrides to the Baseline (design §5.2; requirements 15.10, 15.14, 19.1–19.3, D-2).
 *
 * Pure and total for inputs within its declared types (design §4.4.1, OD-07). Inputs are never
 * mutated; every result is a new object. Nothing is rounded.
 */
import type { Appliance } from '../models/appliance';
import type { ApplianceOverride, OverrideMap } from '../models/scenario';

/**
 * An Appliance as simulated: the Baseline Appliance with its overrides applied, plus the
 * exclusion flag (15.10).
 */
export interface EffectiveAppliance extends Appliance {
  readonly isExcluded: boolean;
}

/**
 * Applies one override to a Baseline Appliance (19.1, 19.2, 15.14).
 *
 * `hoursPerDay`, `daysPerPeriod` and `quantity` take the override's value when it has one and the
 * Baseline value otherwise (A-5). `powerWatts`, `name`, `category`, `description` and `id` always
 * come from the Baseline, because `ApplianceOverride` has no such keys (D-2). `isExcluded` is
 * `false` unless the override says otherwise. The optional `description` key is omitted when the
 * Baseline has none.
 *
 * @param base - the Baseline Appliance
 * @param override - its override, if any
 */
export function applyOverride(
  base: Appliance,
  override: ApplianceOverride | undefined
): EffectiveAppliance {
  return {
    id: base.id,
    name: base.name,
    category: base.category,
    powerWatts: base.powerWatts,
    hoursPerDay: override?.hoursPerDay ?? base.hoursPerDay,
    daysPerPeriod: override?.daysPerPeriod ?? base.daysPerPeriod,
    quantity: override?.quantity ?? base.quantity,
    ...(base.description === undefined ? {} : { description: base.description }),
    isExcluded: override?.isExcluded ?? false,
  };
}

/**
 * Reads an own entry only, so ids such as `toString` never pick up an inherited value.
 *
 * Design §5.2 names `Object.hasOwn`; it does not type-check with the project's `lib: ES2020`, so
 * `Object.prototype.hasOwnProperty.call` is used instead (same semantics, as in `readOwn`).
 */
function readOwnOverride(overrides: OverrideMap, id: string): ApplianceOverride | undefined {
  return Object.prototype.hasOwnProperty.call(overrides, id) ? overrides[id] : undefined;
}

/**
 * Applies an override map to a list of Appliances (19.1–19.3).
 *
 * The result follows the order of `appliances`. It iterates Appliances, not override keys, so an
 * orphan override (a key that matches no Appliance) is ignored (19.3). An Appliance without an
 * override keeps its Baseline values (19.2).
 *
 * @param appliances - the Baseline Appliances
 * @param overrides - overrides keyed by Appliance id
 */
export function applyOverrides(
  appliances: readonly Appliance[],
  overrides: OverrideMap
): readonly EffectiveAppliance[] {
  return appliances.map((appliance) =>
    applyOverride(appliance, readOwnOverride(overrides, appliance.id))
  );
}
