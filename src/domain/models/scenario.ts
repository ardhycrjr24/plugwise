import type { ApplianceId } from './appliance';

/**
 * D-2 / D-11: only these four keys can exist. There is deliberately no powerWatts,
 * name, category, or description key, so no override can change them (15.14).
 */
export interface ApplianceOverride {
  readonly hoursPerDay?: number;
  readonly daysPerPeriod?: number;
  readonly quantity?: number;
  readonly isExcluded?: boolean;
}

export const OVERRIDABLE_FIELDS = [
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'isExcluded',
] as const;

export type OverridableField = (typeof OVERRIDABLE_FIELDS)[number];
export type OverridableNumericField = Exclude<OverridableField, 'isExcluded'>;

export type OverrideMap = Readonly<Record<ApplianceId, ApplianceOverride>>;

export interface Scenario {
  readonly id: string;
  readonly name: string;
  /** Empty string when none. */
  readonly description: string;
  /** Keys are Appliance ids; no empty override objects (17.12). */
  readonly applianceOverrides: OverrideMap;
  /** ISO 8601 with zone designator, created as UTC "Z". */
  readonly createdAt: string;
}

export interface InvalidOverrideInput {
  readonly raw: string;
  readonly message: string;
}

/** Ephemeral, never persisted or exported (A-19, 22.5). */
export interface WorkingScenario {
  /** Set when opened from / saved as a Scenario (15.15, D-17). */
  readonly sourceScenarioId: string | null;
  readonly overrides: OverrideMap;
  /** While non-empty: no simulated value is shown and both save actions are disabled. */
  readonly invalidInputs: Readonly<
    Record<ApplianceId, Partial<Record<OverridableNumericField, InvalidOverrideInput>>>
  >;
  /** Bumps on reset/open so row inputs re-initialize. */
  readonly resetCounter: number;
}
