/**
 * Data-set validation shared by the JSON import and the startup loader (requirements 20.2, 21.1,
 * 23.4–23.10, 23.13–23.16, 25.2, 39.1; design §3.5, §7.4, §7.8; DP-12, DP-17, DP-19).
 *
 * Both entry points take an already parsed value (`unknown`); parsing text is the job of the
 * import service and the repository. Neither entry point throws, and a failure never returns a
 * partial data set (23.17). The result is `ValidationResult` (design §3.7): `errors` maps a
 * zero-based JSON path such as `appliances[2].powerWatts` to the rule text of that field. The UI
 * shows `path` and `message` together and lists the first 20 (DP-19).
 *
 * Messages never contain field values (DP-19, 28.3). Two deliberate exceptions follow the
 * requirements: a duplicate-id message lists the duplicated ids (23.6), and a path may contain an
 * object key taken from the file (an Override keyed by an Appliance id, 23.7 and 23.15, or an
 * unknown key).
 */
import { isValidId } from '../factories/id-format';
import type { Appliance } from '../models/appliance';
import type { ApplicationSnapshot, PersistedData } from '../models/data-set';
import {
  MAX_APPLIANCES,
  MAX_BILLING_PERIOD_DAYS,
  MAX_SCENARIOS,
  SCHEMA_VERSION,
} from '../models/limits';
import type { ApplianceOverride, Scenario } from '../models/scenario';
import type { ElectricitySettings } from '../models/settings';
import type { FieldErrors, ValidationResult } from '../models/validation-result';
import { asRecord, checkApplianceId, isPlainObject, readOwn, validateAppliance } from './appliance';
import { findForbiddenKeyPath } from './forbidden-keys';
import { isIsoDateTimeWithZone } from './iso-date';
import { validateOverride } from './override';
import { validateScenarioMeta } from './scenario';
import { checkBillingPeriodDays, validateSettings } from './settings';

/** Import validates an Export_File, snapshot mode the stored Application_Snapshot (design §7.8, §7.4). */
type DataSetMode = 'import' | 'snapshot';

/** Collected errors, keyed by path; the first message for a path wins. */
type ErrorMap = Map<string, string>;

type UnknownRecord = Readonly<Record<string, unknown>>;

const ROOT_PATH = '$';
const TOP_LEVEL_KEYS = ['version', 'appliances', 'settings', 'scenarios', 'isDemoData'] as const;
const APPLIANCE_KEYS = [
  'id',
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
  'description',
] as const;
const SETTINGS_KEYS = ['tariffPerKwh', 'currency', 'billingPeriodDays', 'isExampleTariff'] as const;
const SCENARIO_KEYS = ['id', 'name', 'description', 'applianceOverrides', 'createdAt'] as const;

const UNKNOWN_KEY_MESSAGE = 'This key is not allowed here.';
const DATE_TIME_MESSAGE = 'Must be an ISO 8601 date and time with a time zone.';

function addError(errors: ErrorMap, path: string, message: string): void {
  if (!errors.has(path)) {
    errors.set(path, message);
  }
}

function joinPath(parentPath: string, key: string): string {
  return parentPath === '' ? key : `${parentPath}.${key}`;
}

function failure<T>(errors: ErrorMap): ValidationResult<T> {
  // `Object.fromEntries` defines own properties, so a path such as `__proto__` stays harmless.
  const fieldErrors: FieldErrors = Object.fromEntries(errors);
  return { isValid: false, errors: fieldErrors };
}

function reportUnknownKeys(
  record: UnknownRecord,
  allowedKeys: readonly string[],
  parentPath: string,
  errors: ErrorMap
): void {
  for (const key of Object.keys(record)) {
    if (!allowedKeys.includes(key)) {
      addError(errors, joinPath(parentPath, key), UNKNOWN_KEY_MESSAGE);
    }
  }
}

/** Copies the errors of a field-level validator under `path`, one entry per field. */
function addFieldErrors(errors: ErrorMap, parentPath: string, fieldErrors: FieldErrors): void {
  for (const [field, message] of Object.entries(fieldErrors)) {
    addError(errors, joinPath(parentPath, field), message);
  }
}

/**
 * The `billingPeriodDays` used to bound every `daysPerPeriod` (23.10, 23.13): the file's own
 * value. When that value is itself invalid the settings error is reported, and the largest
 * allowed period stands in so no message can echo the invalid value.
 */
function readBillingPeriodBound(settings: unknown): number {
  if (!isPlainObject(settings)) {
    return MAX_BILLING_PERIOD_DAYS;
  }
  const check = checkBillingPeriodDays(readOwn(settings, 'billingPeriodDays'));
  return check.ok ? check.value : MAX_BILLING_PERIOD_DAYS;
}

function validateSettingsSection(raw: unknown, errors: ErrorMap): ElectricitySettings | null {
  if (!isPlainObject(raw)) {
    addError(errors, 'settings', 'Settings must be an object.');
    return null;
  }
  reportUnknownKeys(raw, SETTINGS_KEYS, 'settings', errors);
  const result = validateSettings(raw);
  if (!result.isValid) {
    addFieldErrors(errors, 'settings', result.errors);
    return null;
  }
  return result.value;
}

/** Lists each valid-format id that occurs more than once, in order of first repetition (23.6). */
function findDuplicateIds(ids: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id) && isValidId(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }
  return [...duplicates];
}

function reportDuplicateIds(
  ids: readonly string[],
  listPath: string,
  noun: string,
  errors: ErrorMap
): void {
  const duplicates = findDuplicateIds(ids);
  if (duplicates.length > 0) {
    addError(
      errors,
      listPath,
      `These ${noun} ids are used more than once: ${duplicates.join(', ')}.`
    );
  }
}

interface AppliancesSection {
  readonly appliances: readonly Appliance[] | null;
  /** Ids of the Appliance records in the file; null when the list could not be read (no orphan check then). */
  readonly knownIds: ReadonlySet<string> | null;
}

function validateAppliancesSection(
  raw: unknown,
  billingPeriodDays: number,
  errors: ErrorMap
): AppliancesSection {
  if (!Array.isArray(raw)) {
    addError(errors, 'appliances', 'Appliances must be a list.');
    return { appliances: null, knownIds: null };
  }
  // Checked before the records so an oversized list does not produce thousands of errors (23.16).
  if (raw.length > MAX_APPLIANCES) {
    addError(errors, 'appliances', `A data set can hold at most ${MAX_APPLIANCES} appliances.`);
    return { appliances: null, knownIds: null };
  }
  const appliances: Appliance[] = [];
  const ids: string[] = [];
  raw.forEach((candidate: unknown, index) => {
    const path = `appliances[${index}]`;
    if (!isPlainObject(candidate)) {
      addError(errors, path, 'Appliance must be an object.');
      return;
    }
    reportUnknownKeys(candidate, APPLIANCE_KEYS, path, errors);
    const id = readOwn(candidate, 'id');
    if (typeof id === 'string') {
      ids.push(id);
    }
    const result = validateAppliance(candidate, { billingPeriodDays });
    if (result.isValid) {
      appliances.push(result.value);
    } else {
      addFieldErrors(errors, path, result.errors);
    }
  });
  reportDuplicateIds(ids, 'appliances', 'appliance', errors);
  return { appliances, knownIds: new Set(ids) };
}

function validateOverrideMap(
  raw: unknown,
  scenarioPath: string,
  options: {
    readonly mode: DataSetMode;
    readonly billingPeriodDays: number;
    readonly knownIds: ReadonlySet<string> | null;
  },
  errors: ErrorMap
): Readonly<Record<string, ApplianceOverride>> | null {
  const mapPath = joinPath(scenarioPath, 'applianceOverrides');
  if (!isPlainObject(raw)) {
    addError(errors, mapPath, 'Overrides must be an object keyed by appliance id.');
    return null;
  }
  const entries: [string, ApplianceOverride][] = [];
  for (const key of Object.keys(raw)) {
    const overridePath = joinPath(mapPath, key);
    // DP-12: orphans make a stored snapshot neither unreadable nor invalid; only an import rejects them (23.7).
    if (options.mode === 'import' && options.knownIds !== null && !options.knownIds.has(key)) {
      addError(errors, overridePath, 'No appliance in the file has this id.');
    }
    const candidate = readOwn(raw, key);
    if (!isPlainObject(candidate)) {
      addError(errors, overridePath, 'Override must be an object.');
      continue;
    }
    const result = validateOverride(candidate, { billingPeriodDays: options.billingPeriodDays });
    if (result.isValid) {
      entries.push([key, result.value]);
    } else {
      addFieldErrors(errors, overridePath, result.errors);
    }
  }
  return Object.fromEntries(entries);
}

function validateScenariosSection(
  raw: unknown,
  options: {
    readonly mode: DataSetMode;
    readonly billingPeriodDays: number;
    readonly knownIds: ReadonlySet<string> | null;
  },
  errors: ErrorMap
): readonly Scenario[] | null {
  if (!Array.isArray(raw)) {
    addError(errors, 'scenarios', 'Scenarios must be a list.');
    return null;
  }
  if (raw.length > MAX_SCENARIOS) {
    addError(errors, 'scenarios', `A data set can hold at most ${MAX_SCENARIOS} scenarios.`);
    return null;
  }
  const scenarios: Scenario[] = [];
  const ids: string[] = [];
  raw.forEach((candidate: unknown, index) => {
    const path = `scenarios[${index}]`;
    if (!isPlainObject(candidate)) {
      addError(errors, path, 'Scenario must be an object.');
      return;
    }
    reportUnknownKeys(candidate, SCENARIO_KEYS, path, errors);
    const id = checkApplianceId(readOwn(candidate, 'id'));
    if (id.ok) {
      ids.push(id.value);
    } else {
      addError(errors, joinPath(path, 'id'), id.message);
    }
    const meta = validateScenarioMeta(candidate);
    if (!meta.isValid) {
      addFieldErrors(errors, path, meta.errors);
    }
    const createdAt = readOwn(candidate, 'createdAt');
    if (!isIsoDateTimeWithZone(createdAt)) {
      addError(errors, joinPath(path, 'createdAt'), DATE_TIME_MESSAGE);
    }
    const applianceOverrides = validateOverrideMap(
      readOwn(candidate, 'applianceOverrides'),
      path,
      options,
      errors
    );
    if (id.ok && meta.isValid && isIsoDateTimeWithZone(createdAt) && applianceOverrides !== null) {
      scenarios.push({
        id: id.value,
        name: meta.value.name,
        description: meta.value.description,
        applianceOverrides,
        createdAt,
      });
    }
  });
  reportDuplicateIds(ids, 'scenarios', 'scenario', errors);
  return scenarios;
}

/**
 * Runs every check of one mode and returns the data, or null after adding at least one error.
 * Order (design §7.8): disallowed keys at any depth (23.8), then top-level object and `version`
 * (23.5, nothing else is reported), then every other check with all errors collected.
 */
function validateDataSet(
  input: unknown,
  mode: DataSetMode,
  errors: ErrorMap
): PersistedData | null {
  const forbiddenPath = findForbiddenKeyPath(input);
  if (forbiddenPath !== null) {
    addError(errors, forbiddenPath, 'This key is not allowed anywhere in the data.');
    return null;
  }
  if (!isPlainObject(input)) {
    addError(errors, ROOT_PATH, 'Data must be a JSON object.');
    return null;
  }
  if (readOwn(input, 'version') !== SCHEMA_VERSION) {
    addError(errors, 'version', `Version must be "${SCHEMA_VERSION}".`);
    return null;
  }

  const timestampKey = mode === 'import' ? 'exportedAt' : 'lastModified';
  reportUnknownKeys(input, [...TOP_LEVEL_KEYS, timestampKey], '', errors);

  const timestamp = readOwn(input, timestampKey);
  // `exportedAt` is optional in an import (DP-19); `lastModified` is required in a snapshot (20.2).
  const isTimestampAbsent = mode === 'import' && timestamp === undefined;
  if (!isTimestampAbsent && !isIsoDateTimeWithZone(timestamp)) {
    addError(errors, timestampKey, DATE_TIME_MESSAGE);
  }

  const isDemoData = readOwn(input, 'isDemoData');
  if (typeof isDemoData !== 'boolean') {
    addError(errors, 'isDemoData', 'Demo data flag must be true or false.');
  }

  const rawSettings = readOwn(input, 'settings');
  const settings = validateSettingsSection(rawSettings, errors);
  const billingPeriodDays = readBillingPeriodBound(rawSettings);
  const { appliances, knownIds } = validateAppliancesSection(
    readOwn(input, 'appliances'),
    billingPeriodDays,
    errors
  );
  const scenarios = validateScenariosSection(
    readOwn(input, 'scenarios'),
    { mode, billingPeriodDays, knownIds },
    errors
  );

  if (
    errors.size > 0 ||
    typeof isDemoData !== 'boolean' ||
    settings === null ||
    appliances === null ||
    scenarios === null
  ) {
    return null;
  }
  return { appliances, settings, scenarios, isDemoData };
}

/**
 * Validates a parsed Export_File in import mode (requirements 23.4–23.10, 23.13–23.16; design
 * §7.8). Required: `version` `"1.0"`, `appliances`, `settings`, `scenarios`, `isDemoData`;
 * `exportedAt` is optional but, when present, an ISO 8601 date-time with zone (DP-19). Unknown
 * keys are rejected at every level, counts are limited to 200 and 50, duplicate ids and Overrides
 * keyed by an unknown Appliance id are rejected. Appliances and Overrides are checked against the
 * file's own `billingPeriodDays` (23.10). `exportedAt` is not part of the result.
 *
 * @param input - the parsed file content
 * @returns the data on success; otherwise every error, keyed by zero-based path (23.17: never partial)
 */
export function validateExportDocument(input: unknown): ValidationResult<PersistedData> {
  const errors: ErrorMap = new Map();
  const data = validateDataSet(input, 'import', errors);
  return data === null ? failure(errors) : { isValid: true, value: data, errors: {} };
}

/**
 * Validates a parsed stored Application_Snapshot in loader mode (requirements 20.2, 21.1, 21.3;
 * design §7.4). Same rules as the import with these differences: `lastModified` is required and
 * `exportedAt` is an unknown key; Overrides keyed by an unknown Appliance id are tolerated
 * (DP-12); more than 200 Appliances, more than 50 Scenarios, duplicate ids or unknown keys make
 * the value invalid, which the loader treats as unreadable (DP-17, OD-02). The Schema_Version
 * check is the same, so a snapshot of another version yields only the version error; migrations
 * run before this function.
 *
 * @param input - the parsed stored value
 */
export function validateSnapshot(input: unknown): ValidationResult<ApplicationSnapshot> {
  const errors: ErrorMap = new Map();
  const data = validateDataSet(input, 'snapshot', errors);
  if (data === null) {
    return failure(errors);
  }
  // Valid data implies `lastModified` passed the date-time check, so this only narrows the type.
  const lastModified = String(readOwn(asRecord(input), 'lastModified'));
  return {
    isValid: true,
    value: { version: SCHEMA_VERSION, lastModified, ...data },
    errors: {},
  };
}
