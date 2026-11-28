/**
 * Domain-wide determinism and non-mutation tests (Task 13.3; design §4, §13.3; requirements 30.4,
 * 30.5). Property 44 and Property 45 run the same inventory of public domain functions
 * (`DOMAIN_CASES`) over generated valid and invalid inputs.
 *
 * Property 44 evaluates every function repeatedly, in forward and reverse order, under four
 * process time zones, several fake system times and several fake `Math.random` values. Property 45
 * calls every function on a deep-frozen copy of the inputs (ES modules are strict, so a write to a
 * frozen object throws) and on an unfrozen copy that is compared with a `structuredClone` taken
 * before the call (this also catches changes to `Set` and `Date` arguments, which freezing does
 * not protect).
 *
 * Scope note (OD-07): the guarantees cover arguments within the declared TypeScript types. Value
 * layer functions typed `unknown` receive arbitrary values (`fc.anything()`).
 */
import { isDeepStrictEqual } from 'node:util';
import * as fc from 'fast-check';
import { afterAll, describe, expect, it, vi } from 'vitest';
import * as billingPeriodModule from '@/domain/calculations/billing-period';
import * as calculationSettingsModule from '@/domain/calculations/calculation-settings';
import * as chartDataModule from '@/domain/calculations/chart-data';
import * as comparisonModule from '@/domain/calculations/comparison';
import * as costModule from '@/domain/calculations/cost';
import * as energyModule from '@/domain/calculations/energy';
import * as guardsModule from '@/domain/calculations/guards';
import * as orderingModule from '@/domain/calculations/ordering';
import * as overridesModule from '@/domain/calculations/overrides';
import * as summaryModule from '@/domain/calculations/summary';
import { checkBillingPeriodReduction } from '@/domain/calculations/billing-period';
import {
  checkCalculationSettings,
  checkCalculationTariff,
} from '@/domain/calculations/calculation-settings';
import { buildChartData } from '@/domain/calculations/chart-data';
import { compareScenario, compareScenarios } from '@/domain/calculations/comparison';
import { calculateCost, calculateTotalCost } from '@/domain/calculations/cost';
import {
  calculateApplianceEnergy,
  calculateTotalEnergy,
  energyOf,
} from '@/domain/calculations/energy';
import {
  guardCost,
  guardEnergy,
  multiplyGuarded,
  percentageChange,
  sumGuarded,
  type GuardIds,
} from '@/domain/calculations/guards';
import {
  compareApplianceRank,
  compareCategoryRank,
  compareScenarioRecency,
  type CategoryKey,
  type RankingKey,
} from '@/domain/calculations/ordering';
import { applyOverride, applyOverrides } from '@/domain/calculations/overrides';
import { buildBaselineSummary } from '@/domain/calculations/summary';
import * as applianceFactoryModule from '@/domain/factories/appliance-factory';
import * as idFormatModule from '@/domain/factories/id-format';
import * as scenarioFactoryModule from '@/domain/factories/scenario-factory';
import {
  collectTakenApplianceIds,
  createAppliance,
  createDuplicateName,
} from '@/domain/factories/appliance-factory';
import { generateUniqueId, isValidId } from '@/domain/factories/id-format';
import { createScenario } from '@/domain/factories/scenario-factory';
import * as changeLabelsModule from '@/domain/formatting/change-labels';
import * as formatModule from '@/domain/formatting/format';
import {
  changeLabel,
  classifyDifference,
  type DifferenceKind,
} from '@/domain/formatting/change-labels';
import {
  formatCost,
  formatEnergy,
  formatLimitMessage,
  formatPercentageChange,
  formatPower,
  formatScenarioDate,
  formatShare,
} from '@/domain/formatting/format';
import { APPLIANCE_CATEGORIES, type Appliance } from '@/domain/models/appliance';
import * as calculationModelModule from '@/domain/models/calculation';
import {
  isOutOfRange,
  type BaselineSummary,
  type CalculationLimit,
  type GuardedNumber,
  type OutOfRangeResult,
  type ResultField,
} from '@/domain/models/calculation';
import type { ApplicationSnapshot, ExportFile, PersistedData } from '@/domain/models/data-set';
import type { ApplianceOverride, OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ApplianceDraft } from '@/domain/models/appliance';
import type { ElectricitySettings, SettingsDraft } from '@/domain/models/settings';
import * as exportFileModule from '@/domain/serialization/export-file';
import * as snapshotModule from '@/domain/serialization/snapshot';
import {
  buildExportFile,
  copyAppliance,
  copyOverride,
  copyOverrideMap,
  copyScenario,
  copySettings,
  exportFileName,
  serializeExportFile,
} from '@/domain/serialization/export-file';
import { buildSnapshot, canExport, serializeSnapshot } from '@/domain/serialization/snapshot';
import * as applianceValidationModule from '@/domain/validation/appliance';
import * as dataSetValidationModule from '@/domain/validation/data-set';
import * as decimalInputModule from '@/domain/validation/decimal-input';
import * as forbiddenKeysModule from '@/domain/validation/forbidden-keys';
import * as isoDateModule from '@/domain/validation/iso-date';
import * as overrideValidationModule from '@/domain/validation/override';
import * as scenarioValidationModule from '@/domain/validation/scenario';
import * as settingsValidationModule from '@/domain/validation/settings';
import * as textModule from '@/domain/validation/text';
import {
  DECIMAL_FIELD_OPTIONS,
  accept,
  asRecord,
  checkApplianceId,
  checkCategory,
  checkDaysPerPeriod,
  checkDecimal,
  checkDecimalText,
  checkDescriptionText,
  checkHoursPerDay,
  checkInteger,
  checkName,
  checkOptionalDescription,
  checkPowerWatts,
  checkQuantity,
  collectErrors,
  formatLimitValue,
  hasTooManyDecimalPlaces,
  invalidResult,
  isPlainObject,
  readOwn,
  readText,
  reject,
  validResult,
  validateAppliance,
  validateApplianceDraft,
} from '@/domain/validation/appliance';
import { validateExportDocument, validateSnapshot } from '@/domain/validation/data-set';
import { parseDecimalInput } from '@/domain/validation/decimal-input';
import { findForbiddenKeyPath } from '@/domain/validation/forbidden-keys';
import { isIsoDateTimeWithZone } from '@/domain/validation/iso-date';
import { validateOverride, validateOverrideInput } from '@/domain/validation/override';
import {
  validateScenarioMeta,
  validateScenarioMetaDraft,
  type ScenarioMetaDraft,
} from '@/domain/validation/scenario';
import {
  checkBillingPeriodDays,
  checkCurrency,
  checkIsExampleTariff,
  checkTariffPerKwh,
  validateSettings,
  validateSettingsDraft,
} from '@/domain/validation/settings';
import { codePointLength, isWhitespaceOnly, trimText } from '@/domain/validation/text';
import { DEMO_DATA } from '@/domain/models/demo-data';
import {
  PROPERTY_NUM_RUNS,
  arbAppliance,
  arbApplianceList,
  arbDecimalText,
  arbDescription,
  arbId,
  arbInvalidValue,
  arbName,
  arbOverride,
  arbOverrideMap,
  arbOverrideMapWithOrphans,
  arbSettings,
  arbText,
  type InvalidValueField,
} from '../../support/arbitraries';

// ---------------------------------------------------------------------------------------------
// Controlled environment: time zone, system clock and Math.random
// ---------------------------------------------------------------------------------------------

/** Zones with different offsets, a DST zone and the largest positive offset (UTC+14). */
const TIME_ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Jakarta', 'Pacific/Kiritimati'] as const;

/** System times far apart: epoch, a DST summer, 2038 (32-bit rollover), end of the 2090s. */
const SYSTEM_TIMES = [
  Date.UTC(1970, 0, 1),
  Date.UTC(2026, 5, 15, 12, 30),
  Date.UTC(2038, 0, 19, 3, 14, 8),
  Date.UTC(2099, 11, 31, 23, 59, 59, 999),
] as const;

const RANDOM_VALUES = [0, 0.25, 0.75, 0.999999] as const;

interface Environment {
  readonly timeZone: string;
  readonly systemTime: number;
  readonly random: number;
}

/** Four environments; `offset` rotates which system time and random value goes with a zone. */
function environments(offset: number): readonly Environment[] {
  return TIME_ZONES.map((timeZone, index) => ({
    timeZone,
    systemTime: SYSTEM_TIMES[(index + offset) % SYSTEM_TIMES.length] ?? 0,
    random: RANDOM_VALUES[(index + offset) % RANDOM_VALUES.length] ?? 0,
  }));
}

function setProcessTimeZone(timeZone: string | undefined): void {
  if (timeZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = timeZone;
  }
}

/**
 * True when assigning `process.env.TZ` at run time changes the local time of `Date` in this
 * worker (it does in a child process, not in a worker thread, where `process.env` is a copy).
 */
function detectTimeZoneSupport(): boolean {
  const original = process.env.TZ;
  try {
    const offsets = TIME_ZONES.map((timeZone) => {
      setProcessTimeZone(timeZone);
      return new Date(2026, 0, 1).getTimezoneOffset();
    });
    return new Set(offsets).size === offsets.length;
  } finally {
    setProcessTimeZone(original);
  }
}

const IS_TIME_ZONE_HONORED = detectTimeZoneSupport();

/**
 * Runs `body` with fake timers, a spy on `Math.random` and an `enter` function that switches the
 * process time zone, system time and random value. Everything is restored afterwards.
 */
function withControlledEnvironment(
  body: (enter: (environment: Environment) => void) => void
): void {
  const originalTimeZone = process.env.TZ;
  vi.useFakeTimers();
  const randomSpy = vi.spyOn(Math, 'random');
  try {
    body((environment) => {
      setProcessTimeZone(environment.timeZone);
      vi.setSystemTime(environment.systemTime);
      randomSpy.mockReturnValue(environment.random);
    });
  } finally {
    randomSpy.mockRestore();
    vi.useRealTimers();
    setProcessTimeZone(originalTimeZone);
  }
}

afterAll(() => {
  // Safety net: a failed test must never leave fake timers or a foreign zone behind.
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------------------------

/** JSON text for failure messages; keeps `-0`, `NaN`, infinities, `undefined` and bigint visible. */
function describeValue(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === 'bigint') return `${item}n`;
    if (item === undefined) return '__undefined';
    if (typeof item === 'number' && (!Number.isFinite(item) || Object.is(item, -0))) {
      return `__number(${Object.is(item, -0) ? '-0' : String(item)})`;
    }
    return item;
  });
}

/**
 * Fails when `actual` and `expected` are not deeply and strictly equal (`Object.is` for numbers,
 * so `NaN` equals `NaN` and `-0` differs from `0`; prototypes, `undefined` properties, `Set` and
 * `Date` contents count). `toStrictEqual` is not used because it compares `constructor` properties,
 * and the forbidden key `constructor` (23.8) is a legal own property of generated inputs.
 */
function expectSameValue(actual: unknown, expected: unknown, message: string): void {
  if (!isDeepStrictEqual(actual, expected)) {
    expect.fail(
      `${message}\nactual:   ${describeValue(actual)}\nexpected: ${describeValue(expected)}`
    );
  }
}

/**
 * Freezes `root` and everything reachable through arrays and own properties of objects. `Set`,
 * `Map` and `Date` are frozen as objects but their contents stay writable, which is why Property 45
 * also compares an unfrozen copy with a clone.
 */
function deepFreeze<T>(root: T): T {
  const pending: unknown[] = [root];
  const seen = new Set<object>();
  while (pending.length > 0) {
    const item = pending.pop();
    if (typeof item === 'object' && item !== null && !seen.has(item)) {
      seen.add(item);
      Object.freeze(item);
      for (const key of Reflect.ownKeys(item)) {
        pending.push(Object.getOwnPropertyDescriptor(item, key)?.value);
      }
    }
  }
  return root;
}

// ---------------------------------------------------------------------------------------------
// Generated inputs
// ---------------------------------------------------------------------------------------------

/** Appliances per generated list: small enough to keep a run fast, large enough for ties. */
const MAX_LIST_LENGTH = 8;
const MAX_SCENARIOS_PER_RUN = 3;
/** Never produced by `arbId`, so the id source can always end with an untaken id. */
const FRESH_ID = 'fresh!id';

const RESULT_FIELDS: readonly ResultField[] = [
  'applianceEnergyKwh',
  'applianceEstimatedCost',
  'categoryEnergyKwh',
  'categorySharePercent',
  'costSharePercent',
  'totalEnergyKwh',
  'totalEstimatedCost',
  'baselineEnergyKwh',
  'simulatedEnergyKwh',
  'energyDifferenceKwh',
  'energySavedKwh',
  'energyPercentageDifference',
  'baselineEstimatedCost',
  'simulatedEstimatedCost',
  'costDifference',
  'costSaved',
  'costPercentageDifference',
];
const CALCULATION_LIMITS: readonly CalculationLimit[] = [
  'maxEnergyKwh',
  'maxCostIdr',
  'percentageNotFinite',
];
const DIFFERENCE_KINDS: readonly DifferenceKind[] = ['energy', 'cost'];
const APPLIANCE_FIELDS = [
  'name',
  'category',
  'powerWatts',
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
] as const satisfies readonly InvalidValueField[];
const SETTINGS_FIELDS = [
  'tariffPerKwh',
  'billingPeriodDays',
  'currency',
  'isExampleTariff',
] as const satisfies readonly InvalidValueField[];

const arbWild: fc.Arbitrary<unknown> = fc.anything({ withBigInt: true, withDate: true });

const arbIsoText: fc.Arbitrary<string> = fc
  .date({
    min: new Date('2000-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString());

const arbOutOfRange: fc.Arbitrary<OutOfRangeResult> = fc.record(
  {
    kind: fc.constant('outOfRange' as const),
    limit: fc.constantFrom(...CALCULATION_LIMITS),
    field: fc.constantFrom(...RESULT_FIELDS),
    applianceId: arbId,
    category: fc.constantFrom(...APPLIANCE_CATEGORIES),
  },
  { requiredKeys: ['kind', 'limit', 'field'] }
);

/** Doubles including NaN, ±Infinity and `-0`, display-rounding edge values, and out-of-range results. */
const arbGuarded: fc.Arbitrary<GuardedNumber> = fc.oneof(
  { weight: 3, arbitrary: fc.double() },
  { weight: 3, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(0, -0, 0.004, -0.004, 0.005, -0.005, 0.4, -0.4, 0.5, -0.5),
  },
  { weight: 2, arbitrary: arbOutOfRange }
);

const arbRankKeys: fc.Arbitrary<RankingKey[]> = fc.array(
  fc.record({
    id: arbId,
    name: arbText(6),
    energyKwh: fc.oneof(fc.constantFrom(0, 1, 2), fc.double({ noNaN: true, min: 0, max: 1e6 })),
  }),
  { maxLength: 8 }
);

const arbCategoryKeys: fc.Arbitrary<CategoryKey[]> = fc.array(
  fc.record({
    category: fc.constantFrom(...APPLIANCE_CATEGORIES),
    energyKwh: fc.oneof(fc.constantFrom(0, 1, 2), fc.double({ noNaN: true, min: 0, max: 1e6 })),
  }),
  { maxLength: 8 }
);

const arbApplianceDraft: fc.Arbitrary<ApplianceDraft> = fc.record({
  name: arbText(20),
  category: fc.oneof(fc.constantFrom(...APPLIANCE_CATEGORIES), arbText(8)),
  powerWatts: arbDecimalText,
  hoursPerDay: arbDecimalText,
  daysPerPeriod: arbDecimalText,
  quantity: arbDecimalText,
  description: arbText(20),
});

const arbSettingsDraft: fc.Arbitrary<SettingsDraft> = fc.record({
  tariffPerKwh: arbDecimalText,
  currency: fc.oneof(fc.constant('IDR'), arbText(4)),
  billingPeriodDays: arbDecimalText,
});

const arbMetaDraft: fc.Arbitrary<ScenarioMetaDraft> = fc.record({
  name: arbText(20),
  description: arbText(20),
});

/** One field of one Appliance replaced by an invalid value of that field (wild or targeted). */
const arbCorruption = fc.record({
  index: fc.nat(),
  field: fc.constantFrom(...APPLIANCE_FIELDS),
  value: fc.oneof(arbWild, ...APPLIANCE_FIELDS.map((field) => arbInvalidValue(field))),
});

const arbSettingsCorruption = fc.record({
  field: fc.constantFrom(...SETTINGS_FIELDS),
  value: fc.oneof(arbWild, ...SETTINGS_FIELDS.map((field) => arbInvalidValue(field))),
});

/** Every argument of the inventory, generated once per property run and shared by all cases. */
interface DomainInputs {
  readonly settings: ElectricitySettings;
  readonly billingPeriodDays: number;
  readonly appliances: readonly Appliance[];
  /** Valid Appliances with up to two corrupted fields and wild entries appended. */
  readonly mixedAppliances: readonly unknown[];
  /** Valid or corrupted settings of unknown type. */
  readonly mixedSettings: unknown;
  readonly overrides: OverrideMap;
  /** Type-valid overrides whose values fail domain validation (OD-07). */
  readonly invalidOverrides: OverrideMap;
  readonly scenarios: readonly Scenario[];
  readonly scenariosWithInvalidOverride: readonly Scenario[];
  readonly data: PersistedData;
  readonly summary: BaselineSummary | null;
  readonly exportFile: ExportFile;
  readonly snapshot: ApplicationSnapshot;
  readonly documents: readonly unknown[];
  readonly forbiddenProbe: unknown;
  readonly wild: unknown;
  readonly wildOther: unknown;
  readonly overrideCandidate: unknown;
  readonly rawNumber: number;
  readonly guarded: readonly GuardedNumber[];
  readonly field: ResultField;
  readonly guardIds: GuardIds;
  readonly rankKeys: readonly RankingKey[];
  readonly categoryKeys: readonly CategoryKey[];
  readonly text: string;
  readonly decimalText: string;
  readonly isoText: string;
  readonly date: Date;
  readonly ids: readonly string[];
  readonly newFields: Omit<Appliance, 'id'>;
  readonly applianceDraft: ApplianceDraft;
  readonly settingsDraft: SettingsDraft;
  readonly metaDraft: ScenarioMetaDraft;
}

function arbScenarios(
  appliances: readonly Appliance[],
  billingPeriodDays: number
): fc.Arbitrary<Scenario[]> {
  return fc.uniqueArray(
    fc.record({
      id: arbId,
      name: arbName,
      description: arbDescription,
      applianceOverrides: arbOverrideMap(appliances, billingPeriodDays),
      createdAt: arbIsoText,
    }),
    { selector: (scenario) => scenario.id, maxLength: MAX_SCENARIOS_PER_RUN }
  );
}

/** Plain JSON copy, like data read back from a file. */
function viaJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

/** Own enumerable entries of an object as a plain record; anything else gives `{}`. */
function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function corruptAppliances(
  appliances: readonly Appliance[],
  corruptions: readonly { index: number; field: string; value: unknown }[],
  extras: readonly unknown[]
): unknown[] {
  const mixed: unknown[] = [...appliances];
  for (const { index, field, value } of corruptions) {
    if (mixed.length > 0) {
      const position = index % mixed.length;
      mixed[position] = { ...toRecord(mixed[position]), [field]: value };
    }
  }
  return [...mixed, ...extras];
}

interface RawInputs {
  readonly settings: ElectricitySettings;
  readonly appliances: Appliance[];
  readonly overrides: OverrideMap;
  readonly scenarios: Scenario[];
  readonly isDemoData: boolean;
  readonly corruptions: { index: number; field: string; value: unknown }[];
  readonly settingsCorruption: { field: string; value: unknown };
  readonly useCorruptSettings: boolean;
  readonly extras: unknown[];
  readonly wild: unknown;
  readonly wildOther: unknown;
  readonly overrideCandidate: unknown;
  readonly rawNumber: number;
  readonly guarded: GuardedNumber[];
  readonly field: ResultField;
  readonly guardIds: GuardIds;
  readonly rankKeys: RankingKey[];
  readonly categoryKeys: CategoryKey[];
  readonly text: string;
  readonly decimalText: string;
  readonly isoText: string;
  readonly date: Date;
  readonly ids: string[];
  readonly newFields: Appliance;
  readonly applianceDraft: ApplianceDraft;
  readonly settingsDraft: SettingsDraft;
  readonly metaDraft: ScenarioMetaDraft;
  readonly exportedAt: string;
  readonly documentVersion: unknown;
}

function buildInputs(raw: RawInputs): DomainInputs {
  const { settings, appliances, overrides, scenarios } = raw;
  const data: PersistedData = { appliances, settings, scenarios, isDemoData: raw.isDemoData };
  const summaryOutcome = buildBaselineSummary(appliances, settings);
  const firstId = appliances[0]?.id;
  const invalidOverride: ApplianceOverride = { hoursPerDay: 1000, daysPerPeriod: 0, quantity: 0.5 };
  const invalidOverrides: OverrideMap =
    firstId === undefined ? overrides : { ...overrides, [firstId]: invalidOverride };
  const exportFile = buildExportFile(data, raw.exportedAt);
  const snapshot = buildSnapshot(data, raw.exportedAt);
  const exported = viaJson(exportFile);
  const storedSnapshot = viaJson(snapshot);
  const { id: _id, ...newFields } = raw.newFields;
  return {
    settings,
    billingPeriodDays: settings.billingPeriodDays,
    appliances,
    mixedAppliances: corruptAppliances(appliances, raw.corruptions, raw.extras),
    mixedSettings: raw.useCorruptSettings
      ? { ...settings, [raw.settingsCorruption.field]: raw.settingsCorruption.value }
      : settings,
    overrides,
    invalidOverrides,
    scenarios,
    scenariosWithInvalidOverride: scenarios.map((scenario, index) =>
      index === 0 ? { ...scenario, applianceOverrides: invalidOverrides } : scenario
    ),
    data,
    summary: summaryOutcome.ok ? summaryOutcome.value : null,
    exportFile,
    snapshot,
    documents: [
      exported,
      storedSnapshot,
      { ...toRecord(exported), version: raw.documentVersion },
      { ...toRecord(storedSnapshot), unexpectedKey: raw.wild },
      raw.wild,
    ],
    // `constructor` is a forbidden key (23.8); the value under it may be any wild value.
    forbiddenProbe: { outer: [{ inner: Object.fromEntries([['constructor', raw.wildOther]]) }] },
    wild: raw.wild,
    wildOther: raw.wildOther,
    overrideCandidate: raw.overrideCandidate,
    rawNumber: raw.rawNumber,
    guarded: raw.guarded,
    field: raw.field,
    guardIds: raw.guardIds,
    rankKeys: raw.rankKeys,
    categoryKeys: raw.categoryKeys,
    text: raw.text,
    decimalText: raw.decimalText,
    isoText: raw.isoText,
    date: raw.date,
    ids: raw.ids,
    newFields,
    applianceDraft: raw.applianceDraft,
    settingsDraft: raw.settingsDraft,
    metaDraft: raw.metaDraft,
  };
}

/** Valid and invalid inputs for every function of the inventory. */
function arbDomainInputs(): fc.Arbitrary<DomainInputs> {
  return arbSettings.chain((settings) =>
    arbApplianceList(settings.billingPeriodDays, 0, MAX_LIST_LENGTH).chain((appliances) =>
      fc
        .record({
          settings: fc.constant(settings),
          appliances: fc.constant(appliances),
          overrides: arbOverrideMapWithOrphans(appliances, settings.billingPeriodDays),
          scenarios: arbScenarios(appliances, settings.billingPeriodDays),
          isDemoData: fc.boolean(),
          corruptions: fc.array(arbCorruption, { maxLength: 2 }),
          settingsCorruption: arbSettingsCorruption,
          useCorruptSettings: fc.boolean(),
          extras: fc.array(arbWild, { maxLength: 2 }),
          wild: arbWild,
          wildOther: arbWild,
          overrideCandidate: fc.oneof(arbOverride(settings.billingPeriodDays), arbWild),
          rawNumber: fc.oneof(fc.double(), fc.double({ min: -1e12, max: 1e12, noNaN: true })),
          guarded: fc.array(arbGuarded, { minLength: 2, maxLength: 4 }),
          field: fc.constantFrom(...RESULT_FIELDS),
          guardIds: fc.record(
            { applianceId: arbId, category: fc.constantFrom(...APPLIANCE_CATEGORIES) },
            { requiredKeys: [] }
          ),
          rankKeys: arbRankKeys,
          categoryKeys: arbCategoryKeys,
          text: arbText(30),
          decimalText: arbDecimalText,
          isoText: fc.oneof(
            arbIsoText,
            fc.constantFrom('2026-02-30T00:00:00Z', '2026-01-01T00:00:00', 'not a date'),
            arbText(30)
          ),
          date: fc.date({
            min: new Date(0),
            max: new Date('2100-12-31T23:59:59.999Z'),
            noInvalidDate: true,
          }),
          ids: fc.array(arbId, { maxLength: 4 }),
          newFields: arbAppliance(settings.billingPeriodDays),
          applianceDraft: arbApplianceDraft,
          settingsDraft: arbSettingsDraft,
          metaDraft: arbMetaDraft,
          exportedAt: arbIsoText,
          documentVersion: fc.oneof(fc.constant('1.0'), arbWild),
        })
        .map(buildInputs)
    )
  );
}

// ---------------------------------------------------------------------------------------------
// Inventory of public domain functions
// ---------------------------------------------------------------------------------------------

interface DomainCase {
  /** Exported function names this case calls (checked against the real exports below). */
  readonly covers: readonly string[];
  /** True when the result legitimately depends on the process time zone (22.2 local date). */
  readonly dependsOnLocalDate: boolean;
  readonly run: (input: DomainInputs) => unknown;
}

function domainCase(
  covers: readonly string[],
  run: (input: DomainInputs) => unknown,
  dependsOnLocalDate = false
): DomainCase {
  return { covers, dependsOnLocalDate, run };
}

/** A fresh id source per call: yields `ids` in order, then an id that is never taken. */
function idSource(ids: readonly string[]): () => string {
  let next = 0;
  return () => {
    const id = ids[next] ?? FRESH_ID;
    next += 1;
    return id;
  };
}

function sortedCopy<T>(items: readonly T[], compare: (left: T, right: T) => number): T[] {
  return [...items].sort(compare);
}

function neighbourComparisons<T>(
  items: readonly T[],
  compare: (left: T, right: T) => number
): number[] {
  return items.slice(1).map((item, index) => compare(items[index] as T, item));
}

function allPairs<T, R>(items: readonly T[], combine: (left: T, right: T) => R): R[] {
  return items.flatMap((left) => items.map((right) => combine(left, right)));
}

const SAMPLE_DECIMAL_RULE: applianceValidationModule.DecimalRule = {
  min: 0,
  max: 100,
  maxFractionDigits: 2,
  notNumberMessage: 'not a number',
  belowMinMessage: 'below',
  aboveMaxMessage: 'above',
  tooManyDecimalsMessage: 'decimals',
};

const DOMAIN_CASES: readonly DomainCase[] = [
  // calculations/energy.ts
  domainCase(['calculateApplianceEnergy'], (i) => [
    ...i.appliances.map((appliance) => calculateApplianceEnergy(appliance, i.billingPeriodDays)),
    ...i.mixedAppliances.map((candidate) =>
      calculateApplianceEnergy(candidate, i.billingPeriodDays)
    ),
    calculateApplianceEnergy(i.wild, i.billingPeriodDays),
    calculateApplianceEnergy(i.appliances[0], i.rawNumber),
  ]),
  domainCase(['calculateTotalEnergy'], (i) => [
    calculateTotalEnergy(i.appliances, i.billingPeriodDays),
    calculateTotalEnergy(i.mixedAppliances, i.billingPeriodDays),
    calculateTotalEnergy(i.mixedAppliances, i.rawNumber),
  ]),
  domainCase(['energyOf'], (i) => i.appliances.map((appliance) => energyOf(appliance))),
  // calculations/cost.ts
  domainCase(['calculateCost'], (i) => [
    calculateCost(i.rawNumber, i.settings.tariffPerKwh),
    calculateCost(i.guarded[0], i.settings.tariffPerKwh, i.field),
    calculateCost(i.wild, i.wildOther),
    calculateCost(i.rawNumber, i.rawNumber, i.field),
  ]),
  domainCase(['calculateTotalCost'], (i) => [
    calculateTotalCost(i.appliances, i.settings),
    calculateTotalCost(i.mixedAppliances, i.mixedSettings),
    calculateTotalCost(i.appliances, i.wild),
  ]),
  // calculations/guards.ts and models/calculation.ts
  domainCase(['guardEnergy'], (i) => [
    guardEnergy(i.rawNumber, i.field),
    guardEnergy(i.rawNumber, i.field, i.guardIds),
  ]),
  domainCase(['guardCost'], (i) => [
    guardCost(i.rawNumber, i.field),
    guardCost(i.rawNumber, i.field, i.guardIds),
  ]),
  domainCase(['sumGuarded'], (i) => [
    sumGuarded(i.guarded, i.field, guardEnergy),
    sumGuarded(i.guarded, i.field, guardCost),
    sumGuarded([], i.field, guardEnergy),
  ]),
  domainCase(['multiplyGuarded'], (i) => [
    ...i.guarded.map((energy) => multiplyGuarded(energy, i.rawNumber, i.field)),
    ...i.guarded.map((energy) => multiplyGuarded(energy, i.settings.tariffPerKwh, i.field)),
  ]),
  domainCase(['percentageChange'], (i) =>
    allPairs(i.guarded, (simulated, baseline) => percentageChange(simulated, baseline, i.field))
  ),
  domainCase(['isOutOfRange'], (i) => [
    ...i.guarded.map((value) => isOutOfRange(value)),
    isOutOfRange(null),
  ]),
  // calculations/summary.ts and chart-data.ts
  domainCase(['buildBaselineSummary'], (i) => [
    buildBaselineSummary(i.appliances, i.settings),
    buildBaselineSummary(i.mixedAppliances, i.mixedSettings),
    buildBaselineSummary(i.appliances, i.wild),
  ]),
  domainCase(['buildChartData'], (i) => (i.summary === null ? null : buildChartData(i.summary))),
  // calculations/ordering.ts (comparators are exercised through Array.prototype.sort of a copy)
  domainCase(['compareApplianceRank'], (i) => [
    sortedCopy(i.rankKeys, compareApplianceRank),
    neighbourComparisons(i.rankKeys, compareApplianceRank),
  ]),
  domainCase(['compareCategoryRank'], (i) => [
    sortedCopy(i.categoryKeys, compareCategoryRank),
    neighbourComparisons(i.categoryKeys, compareCategoryRank),
  ]),
  domainCase(['compareScenarioRecency'], (i) => [
    sortedCopy(i.scenarios, compareScenarioRecency),
    neighbourComparisons(i.scenarios, compareScenarioRecency),
  ]),
  // calculations/billing-period.ts
  domainCase(['checkBillingPeriodReduction'], (i) =>
    [i.billingPeriodDays, 1, 366, i.rawNumber].map((days) =>
      checkBillingPeriodReduction(i.data, days)
    )
  ),
  // calculations/overrides.ts
  domainCase(['applyOverride'], (i) => [
    ...i.appliances.map((appliance) => applyOverride(appliance, i.overrides[appliance.id])),
    ...i.appliances.map((appliance) => applyOverride(appliance, undefined)),
  ]),
  domainCase(['applyOverrides'], (i) => [
    applyOverrides(i.appliances, i.overrides),
    applyOverrides(i.appliances, i.invalidOverrides),
    applyOverrides(i.appliances, {}),
  ]),
  // calculations/comparison.ts
  domainCase(['compareScenario'], (i) => [
    compareScenario(i.appliances, i.overrides, i.settings),
    compareScenario(i.appliances, i.invalidOverrides, i.settings),
    compareScenario(i.mixedAppliances, i.wild, i.mixedSettings),
    compareScenario(i.appliances, i.overrideCandidate, i.settings),
  ]),
  domainCase(['compareScenarios'], (i) => [
    compareScenarios(i.appliances, i.scenarios, i.settings),
    compareScenarios(i.appliances, i.scenariosWithInvalidOverride, i.settings),
    compareScenarios(i.mixedAppliances, i.scenarios, i.mixedSettings),
    compareScenarios(i.appliances, [], i.wild),
  ]),
  // calculations/calculation-settings.ts (internal module)
  domainCase(['checkCalculationTariff', 'checkCalculationSettings'], (i) => [
    checkCalculationTariff(i.rawNumber),
    checkCalculationTariff(i.wild),
    checkCalculationSettings(i.settings),
    checkCalculationSettings(i.mixedSettings),
    checkCalculationSettings(i.wild),
  ]),
  // formatting/format.ts
  domainCase(
    ['formatEnergy', 'formatCost', 'formatPercentageChange', 'formatShare', 'formatPower'],
    (i) => {
      const values: readonly unknown[] = [i.rawNumber, ...i.guarded, i.wild, i.wildOther, null];
      return [formatEnergy, formatCost, formatPercentageChange, formatShare, formatPower].map(
        (format) => values.map((value) => format(value))
      );
    }
  ),
  // Local time, so the result depends on the zone (DP-28).
  domainCase(
    ['formatScenarioDate'],
    (i) =>
      [i.isoText, i.text, ...i.scenarios.map((scenario) => scenario.createdAt)].map(
        formatScenarioDate
      ),
    true
  ),
  domainCase(['formatLimitMessage'], () =>
    CALCULATION_LIMITS.map((limit) => formatLimitMessage(limit))
  ),
  // formatting/change-labels.ts
  domainCase(['classifyDifference', 'changeLabel'], (i) =>
    DIFFERENCE_KINDS.flatMap((kind) =>
      i.guarded.flatMap((value) => [classifyDifference(value, kind), changeLabel(value, kind)])
    )
  ),
  // validation/appliance.ts, settings.ts, override.ts, scenario.ts
  domainCase(['validateAppliance'], (i) => [
    ...i.appliances.map((appliance) =>
      validateAppliance(appliance, { billingPeriodDays: i.billingPeriodDays })
    ),
    ...i.mixedAppliances.map((candidate) =>
      validateAppliance(candidate, { billingPeriodDays: i.billingPeriodDays })
    ),
    validateAppliance(i.wild, { billingPeriodDays: i.rawNumber }),
  ]),
  domainCase(['validateApplianceDraft'], (i) => [
    validateApplianceDraft(i.applianceDraft, { billingPeriodDays: i.billingPeriodDays }),
    validateApplianceDraft(i.applianceDraft, { billingPeriodDays: i.rawNumber }),
  ]),
  domainCase(['validateSettings'], (i) => [
    validateSettings(i.settings),
    validateSettings(i.mixedSettings),
    validateSettings(i.wild),
  ]),
  domainCase(['validateSettingsDraft'], (i) => validateSettingsDraft(i.settingsDraft)),
  domainCase(['validateOverride'], (i) => [
    validateOverride(i.overrideCandidate, { billingPeriodDays: i.billingPeriodDays }),
    validateOverride(i.wild, { billingPeriodDays: i.billingPeriodDays }),
    ...Object.values(i.overrides).map((override) =>
      validateOverride(override, { billingPeriodDays: i.billingPeriodDays })
    ),
    ...Object.values(i.invalidOverrides).map((override) =>
      validateOverride(override, { billingPeriodDays: i.billingPeriodDays })
    ),
  ]),
  domainCase(['validateOverrideInput'], (i) =>
    (['hoursPerDay', 'daysPerPeriod', 'quantity'] as const).flatMap((field) => [
      validateOverrideInput(field, i.decimalText, { billingPeriodDays: i.billingPeriodDays }),
      validateOverrideInput(field, i.text, { billingPeriodDays: i.billingPeriodDays }),
    ])
  ),
  domainCase(['validateScenarioMeta'], (i) => [
    validateScenarioMeta(i.wild),
    validateScenarioMeta(i.metaDraft),
    ...i.scenarios.map((scenario) => validateScenarioMeta(scenario)),
  ]),
  domainCase(['validateScenarioMetaDraft'], (i) => validateScenarioMetaDraft(i.metaDraft)),
  // validation/data-set.ts
  domainCase(['validateExportDocument'], (i) => [
    ...i.documents.map((document) => validateExportDocument(document)),
    validateExportDocument(i.exportFile),
  ]),
  domainCase(['validateSnapshot'], (i) => [
    ...i.documents.map((document) => validateSnapshot(document)),
    validateSnapshot(i.snapshot),
  ]),
  // validation/decimal-input.ts, text.ts, iso-date.ts, forbidden-keys.ts
  domainCase(['parseDecimalInput'], (i) => [
    parseDecimalInput(i.decimalText, { isInteger: false, fieldLabel: 'Value' }),
    parseDecimalInput(i.decimalText, { isInteger: true, fieldLabel: 'Count' }),
    parseDecimalInput(i.text, { isInteger: false, fieldLabel: 'Value' }),
  ]),
  domainCase(['codePointLength', 'isWhitespaceOnly', 'trimText'], (i) => [
    codePointLength(i.text),
    isWhitespaceOnly(i.text),
    trimText(i.text),
    trimText(i.decimalText),
  ]),
  domainCase(['isIsoDateTimeWithZone'], (i) => [
    isIsoDateTimeWithZone(i.isoText),
    isIsoDateTimeWithZone(i.wild),
    isIsoDateTimeWithZone(i.date.toISOString()),
  ]),
  domainCase(['findForbiddenKeyPath'], (i) => [
    findForbiddenKeyPath(i.wild),
    findForbiddenKeyPath(i.forbiddenProbe),
    findForbiddenKeyPath(i.data),
    ...i.documents.map((document) => findForbiddenKeyPath(document)),
  ]),
  // validation field checks, result builders and guards on unknown values
  domainCase(
    [
      'accept',
      'reject',
      'validResult',
      'invalidResult',
      'collectErrors',
      'isPlainObject',
      'asRecord',
      'readOwn',
      'readText',
      'formatLimitValue',
      'hasTooManyDecimalPlaces',
      'checkDecimal',
      'checkInteger',
      'checkDecimalText',
      'checkName',
      'checkDescriptionText',
      'checkOptionalDescription',
      'checkCategory',
      'checkApplianceId',
      'checkPowerWatts',
      'checkHoursPerDay',
      'checkDaysPerPeriod',
      'checkQuantity',
      'checkTariffPerKwh',
      'checkBillingPeriodDays',
      'checkCurrency',
      'checkIsExampleTariff',
    ],
    (i) => [
      accept(i.wild),
      reject(i.text),
      validResult(i.wild),
      invalidResult({ field: i.text }),
      collectErrors({ first: accept(i.wild), second: reject(i.text) }),
      isPlainObject(i.wild),
      asRecord(i.wild),
      readOwn(asRecord(i.wild), i.text),
      readText(i.wild, i.text),
      readText(i.applianceDraft, 'name'),
      formatLimitValue(i.rawNumber),
      hasTooManyDecimalPlaces(i.rawNumber, 2),
      checkDecimal(i.wild, SAMPLE_DECIMAL_RULE),
      checkDecimal(i.rawNumber, SAMPLE_DECIMAL_RULE),
      checkInteger(i.wild, 1, 10, i.text),
      checkInteger(i.rawNumber, 1, 10, i.text),
      checkDecimalText(i.decimalText, DECIMAL_FIELD_OPTIONS.powerWatts, checkPowerWatts),
      checkDecimalText(i.text, DECIMAL_FIELD_OPTIONS.quantity, checkQuantity),
      checkName(i.wild, 'Name'),
      checkName(i.text, 'Name'),
      checkDescriptionText(i.wild, 'Description'),
      checkDescriptionText(i.text, 'Description'),
      checkOptionalDescription(i.wild, 'Description'),
      checkOptionalDescription(undefined, 'Description'),
      checkCategory(i.wild),
      checkCategory(i.appliances[0]?.category),
      checkApplianceId(i.wild),
      checkApplianceId(i.appliances[0]?.id),
      checkPowerWatts(i.wild),
      checkPowerWatts(i.rawNumber),
      checkHoursPerDay(i.wild),
      checkHoursPerDay(i.rawNumber),
      checkDaysPerPeriod(i.wild, i.billingPeriodDays),
      checkDaysPerPeriod(i.rawNumber, i.rawNumber),
      checkQuantity(i.wild),
      checkQuantity(i.rawNumber),
      checkTariffPerKwh(i.wild),
      checkTariffPerKwh(i.rawNumber),
      checkBillingPeriodDays(i.wild),
      checkBillingPeriodDays(i.rawNumber),
      checkCurrency(i.wild),
      checkCurrency(i.settings.currency),
      checkIsExampleTariff(i.wild),
      checkIsExampleTariff(i.settings.isExampleTariff),
    ]
  ),
  // factories (identifiers and the clock are injected, never read)
  domainCase(['collectTakenApplianceIds'], (i) => [
    collectTakenApplianceIds(i.appliances, i.scenarios, i.overrides),
    collectTakenApplianceIds([], [], {}),
  ]),
  domainCase(['createAppliance', 'generateUniqueId'], (i) => {
    const takenIds = collectTakenApplianceIds(i.appliances, i.scenarios, i.overrides);
    return [
      createAppliance(i.newFields, takenIds, idSource(i.ids)),
      createAppliance(i.newFields, new Set(i.ids), idSource(i.ids)),
      generateUniqueId(idSource([...takenIds, ...i.ids]), takenIds),
    ];
  }),
  domainCase(['createScenario'], (i) => {
    const takenIds = collectTakenApplianceIds(i.appliances, i.scenarios, i.overrides);
    const fields = { name: i.metaDraft.name, description: i.metaDraft.description };
    return createScenario(fields, takenIds, idSource(i.ids), () => i.date);
  }),
  domainCase(['createDuplicateName'], (i) => [
    createDuplicateName(i.text),
    ...i.appliances.map((appliance) => createDuplicateName(appliance.name)),
  ]),
  domainCase(['isValidId'], (i) => [isValidId(i.text), ...i.ids.map((id) => isValidId(id))]),
  // serialization/export-file.ts and snapshot.ts
  domainCase(['copyAppliance', 'copySettings', 'copyOverride'], (i) => [
    ...i.appliances.map((appliance) => copyAppliance(appliance)),
    copySettings(i.settings),
    ...Object.values(i.overrides).map((override) => copyOverride(override)),
  ]),
  domainCase(['copyOverrideMap', 'copyScenario'], (i) => [
    copyOverrideMap(i.overrides, i.appliances, true),
    copyOverrideMap(i.overrides, i.appliances, false),
    ...i.scenarios.map((scenario) => copyScenario(scenario, i.appliances, true)),
    ...i.scenarios.map((scenario) => copyScenario(scenario, i.appliances, false)),
  ]),
  domainCase(['buildExportFile', 'serializeExportFile'], (i) => [
    buildExportFile(i.data, i.isoText),
    serializeExportFile(i.exportFile),
    serializeExportFile(buildExportFile(i.data, i.isoText)),
  ]),
  domainCase(['buildSnapshot', 'serializeSnapshot', 'canExport'], (i) => [
    canExport(i.data),
    buildSnapshot(i.data, i.isoText),
    serializeSnapshot(i.snapshot),
    serializeSnapshot(buildSnapshot(i.data, i.isoText)),
  ]),
  // Local calendar date of the given Date (22.2): the one result that depends on the time zone.
  domainCase(['exportFileName'], (i) => exportFileName(i.date), true),
];

/** Names of all functions called by the inventory. */
const COVERED_FUNCTIONS: ReadonlySet<string> = new Set(
  DOMAIN_CASES.flatMap((domainFunction) => domainFunction.covers)
);

/** Longest run allowed for a property that evaluates the whole inventory many times per input. */
const PROPERTY_TIMEOUT_MS = 120_000;

function caseLabel(domainFunction: DomainCase): string {
  return domainFunction.covers.join(', ');
}

// ---------------------------------------------------------------------------------------------
// Property 44
// ---------------------------------------------------------------------------------------------

describe('Property 44: Domain functions are deterministic', () => {
  // Feature: plugwise, Property 44: Domain functions are deterministic
  // **Validates: Requirements 30.4**
  it(
    'returns deeply equal results for repeated calls, any call order, time zone, system clock and random value',
    () => {
      const indexed = DOMAIN_CASES.map((domainFunction, index) => ({ domainFunction, index }));
      const forward = indexed;
      const reversed = [...indexed].reverse();
      let runs = 0;
      // Share of runs that reach the main path of the functions and the error paths.
      let comparedRuns = 0;
      let acceptedDocumentRuns = 0;
      let rejectedCandidateRuns = 0;
      let rejectedSettingsRuns = 0;

      withControlledEnvironment((enter) => {
        fc.assert(
          fc.property(arbDomainInputs(), (inputs) => {
            runs += 1;
            const context = describeValue(inputs);
            const options = { billingPeriodDays: inputs.billingPeriodDays };
            if (compareScenarios(inputs.appliances, inputs.scenarios, inputs.settings).ok) {
              comparedRuns += 1;
            }
            if (validateExportDocument(inputs.documents[0]).isValid) {
              acceptedDocumentRuns += 1;
            }
            if (inputs.mixedAppliances.some((item) => !validateAppliance(item, options).isValid)) {
              rejectedCandidateRuns += 1;
            }
            if (!validateSettings(inputs.mixedSettings).isValid) {
              rejectedSettingsRuns += 1;
            }
            // First result of every function; the local-date function is keyed by zone too.
            const firstResults = new Map<string, unknown>();

            const evaluate = (
              environment: Environment,
              order: typeof indexed,
              isRepeated: boolean
            ): void => {
              enter(environment);
              for (const { domainFunction, index } of order) {
                const where = `${caseLabel(domainFunction)} @ TZ=${environment.timeZone}, clock=${environment.systemTime}, random=${environment.random}`;
                const result = domainFunction.run(inputs);
                const key = domainFunction.dependsOnLocalDate
                  ? `${environment.timeZone}#${index}`
                  : `#${index}`;
                if (firstResults.has(key)) {
                  expectSameValue(result, firstResults.get(key), `${where} | ${context}`);
                } else {
                  firstResults.set(key, result);
                }
                if (isRepeated) {
                  expectSameValue(
                    domainFunction.run(inputs),
                    result,
                    `repeat of ${where} | ${context}`
                  );
                }
              }
            };

            // Pass 1: zones in order, functions in order, every call repeated at once.
            for (const environment of environments(0)) {
              evaluate(environment, forward, true);
            }
            // Pass 2: other system times and random values, zones and functions in reverse.
            for (const environment of [...environments(1)].reverse()) {
              evaluate(environment, reversed, false);
            }
          }),
          { numRuns: PROPERTY_NUM_RUNS }
        );
      });

      expect(runs).toBeGreaterThanOrEqual(100);
      // Valid inputs take the main path in every run; invalid ones occur as well.
      expect(comparedRuns).toBe(runs);
      expect(acceptedDocumentRuns).toBe(runs);
      expect(rejectedCandidateRuns).toBeGreaterThan(0);
      expect(rejectedSettingsRuns).toBeGreaterThan(0);
    },
    PROPERTY_TIMEOUT_MS
  );
});

// ---------------------------------------------------------------------------------------------
// Property 45
// ---------------------------------------------------------------------------------------------

/** Runs `call`; the outcome says whether it threw, with the error text when it did. */
function attempt(call: () => unknown): { threw: false } | { threw: true; error: string } {
  try {
    call();
    return { threw: false };
  } catch (error) {
    return { threw: true, error: String(error) };
  }
}

/** Names the first function of the inventory that changes `pristine` when run on a clone. */
function findMutatingFunction(pristine: DomainInputs): string {
  for (const domainFunction of DOMAIN_CASES) {
    const copy = structuredClone(pristine);
    try {
      domainFunction.run(copy);
      if (!isDeepStrictEqual(copy, pristine)) {
        return caseLabel(domainFunction);
      }
    } catch {
      return caseLabel(domainFunction);
    }
  }
  return '(none found when run one by one)';
}

describe('Property 45: Domain functions do not mutate inputs', () => {
  // Feature: plugwise, Property 45: Domain functions do not mutate inputs
  // **Validates: Requirements 30.5**
  it(
    'leaves every argument deep-equal to a structuredClone taken before the call, also when it is deep-frozen',
    () => {
      let runs = 0;
      let frozenCalls = 0;

      fc.assert(
        fc.property(arbDomainInputs(), (generated) => {
          runs += 1;
          // fast-check builds records with a null prototype; clones are plain objects, so the
          // arguments are normalized first and every later comparison is strict.
          const inputs = structuredClone(generated);
          const context = describeValue(inputs);
          const pristine = structuredClone(inputs);

          // Unfrozen copy: catches silent changes, including to Set and Date contents.
          const unfrozen = structuredClone(inputs);
          for (const domainFunction of DOMAIN_CASES) {
            domainFunction.run(unfrozen);
          }
          if (!isDeepStrictEqual(unfrozen, pristine)) {
            expectSameValue(
              unfrozen,
              pristine,
              `${findMutatingFunction(pristine)} changed an argument | ${context}`
            );
          }

          // Deep-frozen arguments: any write throws a TypeError in strict mode (ES modules).
          deepFreeze(inputs);
          for (const domainFunction of DOMAIN_CASES) {
            const outcome = attempt(() => domainFunction.run(inputs));
            expect(
              outcome,
              `${caseLabel(domainFunction)} threw on deep-frozen arguments (attempted mutation?) | ${context}`
            ).toStrictEqual({ threw: false });
            frozenCalls += 1;
          }
          expectSameValue(
            inputs,
            pristine,
            `arguments changed after calls on frozen inputs | ${context}`
          );
        }),
        { numRuns: PROPERTY_NUM_RUNS }
      );

      expect(runs).toBeGreaterThanOrEqual(100);
      expect(frozenCalls).toBe(runs * DOMAIN_CASES.length);
    },
    PROPERTY_TIMEOUT_MS
  );
});

// ---------------------------------------------------------------------------------------------
// Examples, harness checks and the inventory guard
// ---------------------------------------------------------------------------------------------

/** Checks the oracle used by Property 45 on a clone: true when `call` changes `argument`. */
function changesArgument<T>(argument: T, call: (argument: T) => unknown): boolean {
  const before = structuredClone(argument);
  call(argument);
  return !isDeepStrictEqual(argument, before);
}

/** `plugwise-YYYY-MM-DD.json` for the calendar date of `instant` in `timeZone` (from Intl). */
function expectedFileName(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? '';
  return `plugwise-${part('year')}-${part('month')}-${part('day')}.json`;
}

describe('controlled environment', () => {
  it('changes the system clock and Math.random between environments (negative control)', () => {
    withControlledEnvironment((enter) => {
      const [first, , third] = environments(0);
      expect(first).toBeDefined();
      expect(third).toBeDefined();
      enter(first as Environment);
      const before = { year: new Date().getFullYear(), random: Math.random() };
      enter(third as Environment);
      const after = { year: new Date().getFullYear(), random: Math.random() };
      expect(before.year).toBe(1970);
      expect(after.year).toBe(2038);
      expect(before.random).not.toBe(after.random);
    });
  });

  it.skipIf(!IS_TIME_ZONE_HONORED)(
    'changes the local time of Date when process.env.TZ is assigned at run time',
    () => {
      withControlledEnvironment((enter) => {
        const offsets = environments(0).map((environment) => {
          enter(environment);
          return new Date(2026, 0, 1).getTimezoneOffset();
        });
        // UTC, Los Angeles (UTC-8), Jakarta (UTC+7), Kiritimati (UTC+14) in January.
        expect(offsets).toStrictEqual([0, 480, -420, -840]);
      });
    }
  );

  it('restores the time zone, the clock and Math.random afterwards', () => {
    const zoneBefore = process.env.TZ;
    const randomBefore = Math.random;
    withControlledEnvironment((enter) => {
      enter({ timeZone: 'Asia/Jakarta', systemTime: 0, random: 0.5 });
    });
    expect(process.env.TZ).toBe(zoneBefore);
    expect(Math.random).toBe(randomBefore);
    expect(vi.isFakeTimers()).toBe(false);
  });
});

describe('exportFileName local date (22.2)', () => {
  const instants = [
    Date.UTC(2026, 0, 1, 0, 30),
    Date.UTC(2026, 5, 15, 23, 30),
    Date.UTC(2024, 1, 29, 12, 0),
    Date.UTC(2099, 11, 31, 23, 59),
  ] as const;

  it.skipIf(!IS_TIME_ZONE_HONORED).each(TIME_ZONES)(
    'is deterministic per (Date, zone) and equals the local calendar date in %s',
    (timeZone) => {
      withControlledEnvironment((enter) => {
        for (const instant of instants) {
          enter({ timeZone, systemTime: SYSTEM_TIMES[1], random: 0.1 });
          const first = exportFileName(new Date(instant));
          enter({ timeZone, systemTime: SYSTEM_TIMES[3], random: 0.9 });
          expect(exportFileName(new Date(instant))).toBe(first);
          expect(first).toBe(expectedFileName(instant, timeZone));
        }
      });
    }
  );

  it.skipIf(!IS_TIME_ZONE_HONORED)(
    'depends on the time zone only through the local date: one instant, different names',
    () => {
      withControlledEnvironment((enter) => {
        const names = TIME_ZONES.map((timeZone) => {
          enter({ timeZone, systemTime: SYSTEM_TIMES[0], random: 0 });
          return exportFileName(new Date(Date.UTC(2026, 0, 1, 0, 30)));
        });
        expect(names).toStrictEqual([
          'plugwise-2026-01-01.json',
          'plugwise-2025-12-31.json',
          'plugwise-2026-01-01.json',
          'plugwise-2026-01-01.json',
        ]);
      });
    }
  );
});

describe('non-mutation oracle', () => {
  it('deepFreeze freezes nested arrays and objects so that writes throw', () => {
    const frozen = deepFreeze({ list: [{ value: 1 }], nested: { deeper: { items: [1, 2, 3] } } });
    expect(() => frozen.list.push({ value: 2 })).toThrow(TypeError);
    expect(() => {
      (frozen.list[0] as { value: number }).value = 9;
    }).toThrow(TypeError);
    expect(() => frozen.nested.deeper.items.sort((left, right) => right - left)).toThrow(TypeError);
  });

  it('detects changes to arrays, objects and Sets, and accepts copies', () => {
    expect(changesArgument({ list: [3, 1, 2] }, (argument) => argument.list.sort())).toBe(true);
    expect(changesArgument(new Set([1]), (argument) => argument.add(2))).toBe(true);
    expect(changesArgument({ list: [3, 1, 2] }, (argument) => [...argument.list].sort())).toBe(
      false
    );
  });

  it('gives the same results for deep-frozen and unfrozen demo data', () => {
    const scenario: Scenario = {
      id: 'demo-scenario',
      name: 'Shorter AC use',
      description: '',
      applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const run = (data: PersistedData): unknown => [
      buildBaselineSummary(data.appliances, data.settings),
      compareScenarios(data.appliances, [scenario], data.settings),
      calculateTotalCost(data.appliances, data.settings),
    ];
    const unfrozen = structuredClone(DEMO_DATA);
    const frozen = deepFreeze(structuredClone(DEMO_DATA));
    expect(run(frozen)).toStrictEqual(run(unfrozen));
    expect(frozen).toStrictEqual(DEMO_DATA);
  });
});

describe('Property 44 reference example', () => {
  it('gives 120 kWh for the 500 W, 8 h, 30 day air conditioner in every environment', () => {
    const ac: Appliance = {
      id: 'ac',
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    };
    withControlledEnvironment((enter) => {
      for (const environment of [...environments(0), ...environments(2)]) {
        enter(environment);
        expect(calculateApplianceEnergy(ac, 30)).toStrictEqual({ ok: true, value: 120 });
      }
    });
  });
});

/** Every module with domain functions; functions of new modules must be added here and below. */
const DOMAIN_MODULES: Readonly<Record<string, object>> = {
  'calculations/billing-period': billingPeriodModule,
  'calculations/calculation-settings': calculationSettingsModule,
  'calculations/chart-data': chartDataModule,
  'calculations/comparison': comparisonModule,
  'calculations/cost': costModule,
  'calculations/energy': energyModule,
  'calculations/guards': guardsModule,
  'calculations/ordering': orderingModule,
  'calculations/overrides': overridesModule,
  'calculations/summary': summaryModule,
  'factories/appliance-factory': applianceFactoryModule,
  'factories/id-format': idFormatModule,
  'factories/scenario-factory': scenarioFactoryModule,
  'formatting/change-labels': changeLabelsModule,
  'formatting/format': formatModule,
  'models/calculation': calculationModelModule,
  'serialization/export-file': exportFileModule,
  'serialization/snapshot': snapshotModule,
  'validation/appliance': applianceValidationModule,
  'validation/data-set': dataSetValidationModule,
  'validation/decimal-input': decimalInputModule,
  'validation/forbidden-keys': forbiddenKeysModule,
  'validation/iso-date': isoDateModule,
  'validation/override': overrideValidationModule,
  'validation/scenario': scenarioValidationModule,
  'validation/settings': settingsValidationModule,
  'validation/text': textModule,
};

/**
 * Exported functions deliberately left out of the inventory. Empty: every exported function of
 * the modules above is called by `DOMAIN_CASES`. The `index.ts` barrels only re-export these.
 */
const EXCLUDED_FUNCTIONS: ReadonlySet<string> = new Set<string>();

describe('inventory of Properties 44 and 45', () => {
  const exported = Object.entries(DOMAIN_MODULES).flatMap(([moduleName, moduleExports]) =>
    Object.entries(moduleExports)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => ({ moduleName, name }))
  );

  it('names every exported function of the domain modules only once', () => {
    const names = exported.map(({ name }) => name);
    expect(names.length).toBeGreaterThanOrEqual(COVERED_FUNCTIONS.size);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toStrictEqual([]);
  });

  it('calls every exported function of the domain modules', () => {
    const missing = exported
      .filter(({ name }) => !COVERED_FUNCTIONS.has(name) && !EXCLUDED_FUNCTIONS.has(name))
      .map(({ moduleName, name }) => `${moduleName}#${name}`);
    expect(missing).toStrictEqual([]);
  });

  it('lists only functions that exist', () => {
    const existing = new Set(exported.map(({ name }) => name));
    const unknown = [...COVERED_FUNCTIONS, ...EXCLUDED_FUNCTIONS].filter(
      (name) => !existing.has(name)
    );
    expect(unknown).toStrictEqual([]);
  });
});
