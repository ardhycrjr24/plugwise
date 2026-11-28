import type { Appliance } from './appliance';
import type { Scenario } from './scenario';
import type { ElectricitySettings } from './settings';

export interface PersistedData {
  /** List order is the user's order. */
  readonly appliances: readonly Appliance[];
  readonly settings: ElectricitySettings;
  /** Stored in creation order. */
  readonly scenarios: readonly Scenario[];
  readonly isDemoData: boolean;
}

export interface ApplicationSnapshot extends PersistedData {
  readonly version: '1.0';
  /** ISO 8601 UTC, set at each write (20.2). */
  readonly lastModified: string;
}

export interface ExportFile extends PersistedData {
  readonly version: '1.0';
  /** ISO 8601 UTC (22.3). */
  readonly exportedAt: string;
}
