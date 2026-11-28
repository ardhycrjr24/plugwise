/**
 * Billing-period reduction check (requirement 8.5; assumption A-2; design §6.4, §6.2, Property 18).
 *
 * Pure and total for inputs within its declared types (design §4.4.1, OD-07). A new
 * `billingPeriodDays` that has already passed 8.4 must not be lower than the `daysPerPeriod` of any
 * stored Appliance or of any saved Override that sets `daysPerPeriod`.
 *
 * The design names the result `BillingPeriodConflict` (§6.2) but does not define its fields; the
 * shape below is the minimum that 8.5 needs ("names each affected Appliance and each affected
 * Scenario") and Property 18 states ("affected lists contain exactly those Appliances and
 * Scenarios").
 */
import type { ApplianceId } from '../models/appliance';
import type { PersistedData } from '../models/data-set';

/** An Appliance whose `daysPerPeriod` exceeds the candidate billing period. */
export interface AffectedAppliance {
  readonly id: ApplianceId;
  readonly name: string;
  readonly daysPerPeriod: number;
}

/** A saved Scenario with at least one Override whose `daysPerPeriod` exceeds the candidate. */
export interface AffectedScenario {
  readonly id: string;
  readonly name: string;
  /** Appliance ids of the offending Overrides, in Appliance list order. */
  readonly applianceIds: readonly ApplianceId[];
}

/** Everything that blocks the save. At least one list is non-empty. */
export interface BillingPeriodConflict {
  readonly appliances: readonly AffectedAppliance[];
  readonly scenarios: readonly AffectedScenario[];
}

/**
 * Checks a candidate `billingPeriodDays` against the stored data (8.5).
 *
 * Condition: an Appliance or an Override is affected when `daysPerPeriod > newBillingPeriodDays`
 * (a value equal to the period is allowed). Appliances keep list order; Scenarios keep storage
 * order; the Overrides of a Scenario are listed in Appliance list order, because JavaScript
 * orders integer-like object keys numerically (design §3.5).
 *
 * Overrides keyed by an id that is not in `data.appliances` are ignored: dataset integrity
 * (design §7.8) guarantees there are none, and a deleted Appliance's Overrides are removed with it
 * (3.3). The Working_Scenario is not an input: it is always empty while the Settings page is
 * shown (design §6.4).
 *
 * @param data - the stored Appliances and Scenarios (validated data)
 * @param newBillingPeriodDays - a candidate that passed 8.4
 * @returns the conflict to report, or `null` when the save may proceed
 */
export function checkBillingPeriodReduction(
  data: Pick<PersistedData, 'appliances' | 'scenarios'>,
  newBillingPeriodDays: number
): BillingPeriodConflict | null {
  const appliances = data.appliances
    .filter((appliance) => appliance.daysPerPeriod > newBillingPeriodDays)
    .map(({ id, name, daysPerPeriod }) => ({ id, name, daysPerPeriod }));

  const scenarios: AffectedScenario[] = [];
  for (const scenario of data.scenarios) {
    const applianceIds = data.appliances
      .filter((appliance) => {
        const override = Object.prototype.hasOwnProperty.call(
          scenario.applianceOverrides,
          appliance.id
        )
          ? scenario.applianceOverrides[appliance.id]
          : undefined;
        return (override?.daysPerPeriod ?? 0) > newBillingPeriodDays;
      })
      .map((appliance) => appliance.id);
    if (applianceIds.length > 0) {
      scenarios.push({ id: scenario.id, name: scenario.name, applianceIds });
    }
  }

  return appliances.length > 0 || scenarios.length > 0 ? { appliances, scenarios } : null;
}
