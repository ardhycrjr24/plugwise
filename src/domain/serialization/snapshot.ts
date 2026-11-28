/**
 * Application_Snapshot building and serialization (requirements 20.2, 20.4; design §3.5, §7.2,
 * §7.3). Pure: `lastModified` is a parameter. Reading goes the other way through the repository
 * (`JSON.parse`, migrations) and `validateSnapshot`.
 */
import type { ApplicationSnapshot, PersistedData } from '../models/data-set';
import { SCHEMA_VERSION } from '../models/limits';
import { validateSnapshot } from '../validation/data-set';
import { copyAppliance, copyScenario, copySettings } from './export-file';

/**
 * Builds the full snapshot in canonical key order (`version`, `lastModified`, `appliances`,
 * `settings`, `scenarios`, `isDemoData`). Unlike an export, it keeps Overrides keyed by an unknown
 * Appliance id, so a write never silently changes stored data (DP-12).
 *
 * @param data - the in-memory data set
 * @param lastModified - ISO 8601 UTC time of this write (20.2), supplied by the caller
 */
export function buildSnapshot(data: PersistedData, lastModified: string): ApplicationSnapshot {
  return {
    version: SCHEMA_VERSION,
    lastModified,
    appliances: data.appliances.map(copyAppliance),
    settings: copySettings(data.settings),
    scenarios: data.scenarios.map((scenario) => copyScenario(scenario, data.appliances, true)),
    isDemoData: data.isDemoData,
  };
}

/**
 * The stored value: compact JSON (design §7.2). The objects come from `buildSnapshot`, so the
 * key order is canonical already.
 */
export function serializeSnapshot(snapshot: ApplicationSnapshot): string {
  return JSON.stringify(snapshot);
}

/** Any valid ISO 8601 UTC time: `canExport` only checks validity, it never stores this value. */
const EXPORT_CHECK_TIMESTAMP = '1970-01-01T00:00:00.000Z';

/**
 * True when the in-memory data passes the same snapshot check the loader uses (design §7.1). It
 * needs no persistence controller, so it holds in a Session_Lock and in a normal-session conflict.
 * Never throws.
 *
 * @param data - the in-memory data set
 */
export function canExport(data: PersistedData): boolean {
  try {
    return validateSnapshot(buildSnapshot(data, EXPORT_CHECK_TIMESTAMP)).isValid;
  } catch {
    return false;
  }
}
