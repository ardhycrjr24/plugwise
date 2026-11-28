import type { Appliance, ApplianceId } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import type { OverridableNumericField, OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';

/**
 * Every state transition of the application (design §6.1).
 *
 * Services build complete objects (ids, timestamps, validated values) before dispatching, so the
 * reducer stays pure. Each action maps to one atomic update (design §6.6).
 */
export type AppAction =
  | { type: 'applianceAdded'; appliance: Appliance }
  | { type: 'applianceUpdated'; appliance: Appliance }
  /** The copy is inserted right after the source (DP-8). */
  | { type: 'applianceDuplicated'; sourceId: ApplianceId; copy: Appliance }
  /** Cascades over Scenarios and the Working_Scenario (3.3). */
  | { type: 'applianceDeleted'; id: ApplianceId }
  /** `isExampleTariff` is precomputed by the service (design §6.4). */
  | { type: 'settingsSaved'; settings: ElectricitySettings }
  | { type: 'exampleTariffConfirmed' }
  | { type: 'scenarioCreated'; scenario: Scenario }
  | { type: 'scenarioRenamed'; id: string; name: string }
  | { type: 'scenarioOverridesSaved'; id: string; overrides: OverrideMap }
  | { type: 'scenarioDeleted'; id: string }
  /** Import, reset and cross-tab load (24.2, 26.2). */
  | { type: 'dataReplaced'; data: PersistedData; origin: 'local' | 'external' }
  | {
      type: 'workingOverrideSet';
      applianceId: ApplianceId;
      field: OverridableNumericField;
      value: number;
      baselineValue: number;
    }
  | {
      type: 'workingInputInvalid';
      applianceId: ApplianceId;
      field: OverridableNumericField;
      raw: string;
      message: string;
    }
  | { type: 'workingExclusionSet'; applianceId: ApplianceId; isExcluded: boolean }
  | { type: 'workingReset' }
  | { type: 'workingLoaded'; sourceScenarioId: string; overrides: OverrideMap }
  | { type: 'workingLinked'; sourceScenarioId: string }
  | { type: 'workingCleared' };
