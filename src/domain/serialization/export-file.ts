/**
 * Export_File building and serialization (requirements 22.1–22.5, 25.1–25.3; design §3.5, §7.7;
 * DP-18). Pure: the export time and the file-name date are parameters, never read from a clock.
 */
import type { Appliance } from '../models/appliance';
import type { ExportFile, PersistedData } from '../models/data-set';
import { SCHEMA_VERSION } from '../models/limits';
import type { ApplianceOverride, OverrideMap, Scenario } from '../models/scenario';
import type { ElectricitySettings } from '../models/settings';

const INDENT_WIDTH = 2;
const MONTH_DIGITS = 2;
const DAY_DIGITS = 2;
const YEAR_DIGITS = 4;

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/** Copies an Appliance field by field in canonical order; an absent `description` stays absent (4.1, 25.1(b)). */
export function copyAppliance(appliance: Appliance): Appliance {
  return {
    id: appliance.id,
    name: appliance.name,
    category: appliance.category,
    powerWatts: appliance.powerWatts,
    hoursPerDay: appliance.hoursPerDay,
    daysPerPeriod: appliance.daysPerPeriod,
    quantity: appliance.quantity,
    ...(appliance.description === undefined ? {} : { description: appliance.description }),
  };
}

export function copySettings(settings: ElectricitySettings): ElectricitySettings {
  return {
    tariffPerKwh: settings.tariffPerKwh,
    currency: settings.currency,
    billingPeriodDays: settings.billingPeriodDays,
    isExampleTariff: settings.isExampleTariff,
  };
}

/** Copies an Override in canonical order and leaves out fields that are absent or `undefined`. */
export function copyOverride(override: ApplianceOverride): ApplianceOverride {
  return {
    ...(override.hoursPerDay === undefined ? {} : { hoursPerDay: override.hoursPerDay }),
    ...(override.daysPerPeriod === undefined ? {} : { daysPerPeriod: override.daysPerPeriod }),
    ...(override.quantity === undefined ? {} : { quantity: override.quantity }),
    ...(override.isExcluded === undefined ? {} : { isExcluded: override.isExcluded }),
  };
}

/**
 * Copies an Override map in the order of the Appliance list (design §3.5). With
 * `keepOrphans` the keys that match no Appliance follow, in their own order (stored snapshots
 * keep them, DP-12); without it they are dropped (22.5).
 */
export function copyOverrideMap(
  overrides: OverrideMap,
  appliances: readonly Appliance[],
  keepOrphans: boolean
): OverrideMap {
  const entries: [string, ApplianceOverride][] = [];
  const emitted = new Set<string>();
  for (const { id } of appliances) {
    const override = hasOwn(overrides, id) ? overrides[id] : undefined;
    if (override !== undefined && !emitted.has(id)) {
      emitted.add(id);
      entries.push([id, copyOverride(override)]);
    }
  }
  if (keepOrphans) {
    for (const [key, override] of Object.entries(overrides)) {
      if (!emitted.has(key)) {
        entries.push([key, copyOverride(override)]);
      }
    }
  }
  return Object.fromEntries(entries);
}

export function copyScenario(
  scenario: Scenario,
  appliances: readonly Appliance[],
  keepOrphans: boolean
): Scenario {
  return {
    id: scenario.id,
    name: scenario.name,
    description: scenario.description,
    applianceOverrides: copyOverrideMap(scenario.applianceOverrides, appliances, keepOrphans),
    createdAt: scenario.createdAt,
  };
}

/**
 * Builds the Export_File from the data (design §7.7): fresh objects in canonical key order
 * (`version`, `exportedAt`, `appliances`, `settings`, `scenarios`, `isDemoData`), with every
 * Override keyed by an id that matches no Appliance left out (22.5, 19.3). The input is not
 * modified. The Working_Scenario is not part of `PersistedData`, so it cannot be exported.
 *
 * @param data - the in-memory data set
 * @param exportedAt - ISO 8601 UTC time of the export (22.3), supplied by the caller
 */
export function buildExportFile(data: PersistedData, exportedAt: string): ExportFile {
  return {
    version: SCHEMA_VERSION,
    exportedAt,
    appliances: data.appliances.map(copyAppliance),
    settings: copySettings(data.settings),
    scenarios: data.scenarios.map((scenario) => copyScenario(scenario, data.appliances, false)),
    isDemoData: data.isDemoData,
  };
}

type JsonEntry = readonly [key: string, jsonText: string];

function padding(level: number): string {
  return ' '.repeat(level * INDENT_WIDTH);
}

/** `JSON.stringify(…, null, 2)` layout for an object whose members are already serialized at `level + 1`. */
function objectText(entries: readonly JsonEntry[], level: number): string {
  if (entries.length === 0) {
    return '{}';
  }
  const members = entries.map(
    ([key, jsonText]) => `${padding(level + 1)}${JSON.stringify(key)}: ${jsonText}`
  );
  return `{\n${members.join(',\n')}\n${padding(level)}}`;
}

function arrayText(items: readonly string[], level: number): string {
  if (items.length === 0) {
    return '[]';
  }
  const members = items.map((item) => `${padding(level + 1)}${item}`);
  return `[\n${members.join(',\n')}\n${padding(level)}]`;
}

function applianceText(appliance: Appliance, level: number): string {
  const entries: JsonEntry[] = [
    ['id', JSON.stringify(appliance.id)],
    ['name', JSON.stringify(appliance.name)],
    ['category', JSON.stringify(appliance.category)],
    ['powerWatts', JSON.stringify(appliance.powerWatts)],
    ['hoursPerDay', JSON.stringify(appliance.hoursPerDay)],
    ['daysPerPeriod', JSON.stringify(appliance.daysPerPeriod)],
    ['quantity', JSON.stringify(appliance.quantity)],
  ];
  if (appliance.description !== undefined) {
    entries.push(['description', JSON.stringify(appliance.description)]);
  }
  return objectText(entries, level);
}

function settingsText(settings: ElectricitySettings, level: number): string {
  return objectText(
    [
      ['tariffPerKwh', JSON.stringify(settings.tariffPerKwh)],
      ['currency', JSON.stringify(settings.currency)],
      ['billingPeriodDays', JSON.stringify(settings.billingPeriodDays)],
      ['isExampleTariff', JSON.stringify(settings.isExampleTariff)],
    ],
    level
  );
}

function overrideText(override: ApplianceOverride, level: number): string {
  const entries: JsonEntry[] = [];
  if (override.hoursPerDay !== undefined) {
    entries.push(['hoursPerDay', JSON.stringify(override.hoursPerDay)]);
  }
  if (override.daysPerPeriod !== undefined) {
    entries.push(['daysPerPeriod', JSON.stringify(override.daysPerPeriod)]);
  }
  if (override.quantity !== undefined) {
    entries.push(['quantity', JSON.stringify(override.quantity)]);
  }
  if (override.isExcluded !== undefined) {
    entries.push(['isExcluded', JSON.stringify(override.isExcluded)]);
  }
  return objectText(entries, level);
}

/**
 * Writes the Override map text member by member in Appliance order. `JSON.stringify` of a map
 * would list integer-like ids (`"10"`) first, whatever the order they were added in, so the map
 * is written by hand; orphan keys are not written (22.5).
 */
function overrideMapText(
  overrides: OverrideMap,
  appliances: readonly Appliance[],
  level: number
): string {
  const entries: JsonEntry[] = [];
  const emitted = new Set<string>();
  for (const { id } of appliances) {
    const override = hasOwn(overrides, id) ? overrides[id] : undefined;
    if (override !== undefined && !emitted.has(id)) {
      emitted.add(id);
      entries.push([id, overrideText(override, level + 1)]);
    }
  }
  return objectText(entries, level);
}

function scenarioText(scenario: Scenario, appliances: readonly Appliance[], level: number): string {
  return objectText(
    [
      ['id', JSON.stringify(scenario.id)],
      ['name', JSON.stringify(scenario.name)],
      ['description', JSON.stringify(scenario.description)],
      ['applianceOverrides', overrideMapText(scenario.applianceOverrides, appliances, level + 1)],
      ['createdAt', JSON.stringify(scenario.createdAt)],
    ],
    level
  );
}

/**
 * Serializes an Export_File as `JSON.stringify(file, null, 2) + '\n'` would for data in canonical
 * order (design §7.7), except that Override maps follow the Appliance list (design §3.5). The text
 * depends only on the data, never on the key order of the input objects (25.3). Numbers use the
 * shortest round-trip decimal, text stays Unicode (22.4).
 *
 * @param file - the Export_File, usually from `buildExportFile`
 */
export function serializeExportFile(file: ExportFile): string {
  const text = objectText(
    [
      ['version', JSON.stringify(file.version)],
      ['exportedAt', JSON.stringify(file.exportedAt)],
      [
        'appliances',
        arrayText(
          file.appliances.map((appliance) => applianceText(appliance, 2)),
          1
        ),
      ],
      ['settings', settingsText(file.settings, 1)],
      [
        'scenarios',
        arrayText(
          file.scenarios.map((scenario) => scenarioText(scenario, file.appliances, 2)),
          1
        ),
      ],
      ['isDemoData', JSON.stringify(file.isDemoData)],
    ],
    0
  );
  return `${text}\n`;
}

/**
 * `plugwise-YYYY-MM-DD.json` from the local calendar date of `date` (22.2; DP-18, A-34). The
 * caller supplies the date, so this stays pure for a given `Date` value.
 */
export function exportFileName(date: Date): string {
  const year = String(date.getFullYear()).padStart(YEAR_DIGITS, '0');
  const month = String(date.getMonth() + 1).padStart(MONTH_DIGITS, '0');
  const day = String(date.getDate()).padStart(DAY_DIGITS, '0');
  return `plugwise-${year}-${month}-${day}.json`;
}
