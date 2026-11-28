import type { ApplianceCategory, ApplianceId } from './appliance';
import type { FieldErrors } from './validation-result';

export type CalculationLimit = 'maxEnergyKwh' | 'maxCostIdr' | 'percentageNotFinite';

export type ResultField =
  | 'applianceEnergyKwh'
  | 'applianceEstimatedCost'
  | 'categoryEnergyKwh'
  | 'categorySharePercent'
  | 'costSharePercent'
  | 'totalEnergyKwh'
  | 'totalEstimatedCost'
  | keyof ComparisonResult;

/** 39.2: identifies the affected value and the exceeded limit; never a number. */
export interface OutOfRangeResult {
  readonly kind: 'outOfRange';
  /** For dependents (39.7): the root cause's limit. */
  readonly limit: CalculationLimit;
  readonly field: ResultField;
  readonly applianceId?: ApplianceId;
  readonly category?: ApplianceCategory;
}

export type GuardedNumber = number | OutOfRangeResult;
/** `null` = D-10 "not applicable". */
export type GuardedPercentage = number | null | OutOfRangeResult;

export const isOutOfRange = (v: GuardedPercentage): v is OutOfRangeResult =>
  typeof v === 'object' && v !== null;

/** Exactly the fields of 16.12. */
export interface ComparisonResult {
  readonly baselineEnergyKwh: GuardedNumber;
  readonly simulatedEnergyKwh: GuardedNumber;
  /** simulated − baseline (D-9). */
  readonly energyDifferenceKwh: GuardedNumber;
  /** −energyDifferenceKwh exactly (16.11). */
  readonly energySavedKwh: GuardedNumber;
  /** null when baseline energy = 0 (D-10). */
  readonly energyPercentageDifference: GuardedPercentage;
  readonly baselineEstimatedCost: GuardedNumber;
  readonly simulatedEstimatedCost: GuardedNumber;
  readonly costDifference: GuardedNumber;
  readonly costSaved: GuardedNumber;
  readonly costPercentageDifference: GuardedPercentage;
}

/** Invalid-input results (9.6, 9.7, 10.4–10.6). Never thrown. */
export type InvalidInputError =
  | {
      readonly kind: 'invalidAppliances';
      readonly applianceErrors: Readonly<Record<ApplianceId, FieldErrors>>;
    }
  | {
      readonly kind: 'invalidOverrides';
      readonly overrideErrors: Readonly<Record<ApplianceId, FieldErrors>>;
    }
  | { readonly kind: 'invalidTariff'; readonly message: string }
  | { readonly kind: 'invalidEnergy'; readonly message: string }
  | { readonly kind: 'invalidSettings'; readonly errors: FieldErrors };

export type CalcOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: InvalidInputError };

export interface ApplianceEstimate {
  readonly applianceId: ApplianceId;
  readonly name: string;
  readonly category: ApplianceCategory;
  /** Provably a number for valid appliances (6.15). */
  readonly energyKwh: GuardedNumber;
  /** May be out of range (37.8). */
  readonly estimatedCost: GuardedNumber;
}

export interface RankedEstimate extends ApplianceEstimate {
  /** 1-based (13.6). */
  readonly rank: number;
  /** null when total cost is 0 (DP-24). */
  readonly costSharePercent: GuardedPercentage;
}

export interface CategoryEstimate {
  readonly category: ApplianceCategory;
  readonly energyKwh: GuardedNumber;
  /** (category / total) × 100 (13.7). */
  readonly sharePercent: GuardedPercentage;
}

export interface BaselineSummary {
  /** Records, not quantity (13.3, A-29). */
  readonly applianceCount: number;
  readonly totalEnergyKwh: GuardedNumber;
  readonly totalEstimatedCost: GuardedNumber;
  readonly ranking: readonly RankedEstimate[];
  /** ranking[0] ?? null (13.4, 13.5). */
  readonly highestConsumer: RankedEstimate | null;
  /** Only non-empty categories (13.7). */
  readonly categories: readonly CategoryEstimate[];
}
