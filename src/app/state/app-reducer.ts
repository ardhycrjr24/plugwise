import type { Appliance, ApplianceId } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { MAX_APPLIANCES, MAX_SCENARIOS } from '@/domain/models/limits';
import type {
  ApplianceOverride,
  InvalidOverrideInput,
  OverridableNumericField,
  OverrideMap,
  Scenario,
  WorkingScenario,
} from '@/domain/models/scenario';

import type { AppAction } from './app-actions';
import type { AppState } from './app-state';
import { EMPTY_WORKING } from './initial-state';

type InvalidInputs = WorkingScenario['invalidInputs'];
type InvalidFields = Partial<Record<OverridableNumericField, InvalidOverrideInput>>;

/**
 * Root reducer (design §6.1, §6.6, §5.6).
 *
 * Pure and immutable: it reads no clock, id source or storage, and never changes its arguments.
 * Untouched slices keep their identity. An action that cannot apply (a limit would be exceeded, or
 * an id is unknown) returns the same state, so the reducer never produces corrupt data; services
 * check first and report the user-facing message. `persistence` is never changed (D-26).
 *
 * `dataOrigin` is `'local'` after every action that changes state, except `dataReplaced` with
 * origin `'external'`.
 *
 * @param state - the current state
 * @param action - the transition to apply
 */
export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'applianceAdded':
      return state.data.appliances.length >= MAX_APPLIANCES
        ? state
        : withApplianceChange(state, [...state.data.appliances, action.appliance]);

    case 'applianceUpdated': {
      const index = findApplianceIndex(state, action.appliance.id);
      if (index < 0) return state;
      return withApplianceChange(
        state,
        state.data.appliances.map((current, position) =>
          position === index ? action.appliance : current
        )
      );
    }

    case 'applianceDuplicated': {
      const index = findApplianceIndex(state, action.sourceId);
      if (index < 0 || state.data.appliances.length >= MAX_APPLIANCES) return state;
      return withApplianceChange(state, [
        ...state.data.appliances.slice(0, index + 1),
        action.copy,
        ...state.data.appliances.slice(index + 1),
      ]);
    }

    case 'applianceDeleted':
      return deleteAppliance(state, action.id);

    case 'settingsSaved':
      return withData(state, { ...state.data, settings: action.settings });

    case 'exampleTariffConfirmed':
      // Only the flag changes (7.13); already confirmed means nothing to do.
      return state.data.settings.isExampleTariff
        ? withData(state, {
            ...state.data,
            settings: { ...state.data.settings, isExampleTariff: false },
          })
        : state;

    case 'scenarioCreated':
      return state.data.scenarios.length >= MAX_SCENARIOS
        ? state
        : withData(state, { ...state.data, scenarios: [...state.data.scenarios, action.scenario] });

    case 'scenarioRenamed':
      return updateScenario(state, action.id, (scenario) => ({ ...scenario, name: action.name }));

    case 'scenarioOverridesSaved':
      return updateScenario(state, action.id, (scenario) => ({
        ...scenario,
        applianceOverrides: copyOverrides(action.overrides, applianceIdSet(state)),
      }));

    case 'scenarioDeleted': {
      if (!state.data.scenarios.some((scenario) => scenario.id === action.id)) return state;
      return withData(state, {
        ...state.data,
        scenarios: state.data.scenarios.filter((scenario) => scenario.id !== action.id),
      });
    }

    case 'dataReplaced':
      return {
        ...state,
        data: action.data,
        dataOrigin: action.origin,
        dataGeneration: state.dataGeneration + 1,
        working: EMPTY_WORKING,
      };

    case 'workingOverrideSet':
      return setWorkingOverride(state, action);

    case 'workingInputInvalid':
      return setWorkingInvalid(state, action);

    case 'workingExclusionSet':
      return setWorkingExclusion(state, action.applianceId, action.isExcluded);

    case 'workingReset':
      return withWorking(state, {
        ...state.working,
        overrides: {},
        invalidInputs: {},
        resetCounter: state.working.resetCounter + 1,
      });

    case 'workingLoaded': {
      if (!hasScenario(state, action.sourceScenarioId)) return state;
      return withWorking(state, {
        sourceScenarioId: action.sourceScenarioId,
        overrides: copyOverrides(action.overrides, applianceIdSet(state)),
        invalidInputs: {},
        resetCounter: state.working.resetCounter + 1,
      });
    }

    case 'workingLinked':
      return hasScenario(state, action.sourceScenarioId)
        ? withWorking(state, { ...state.working, sourceScenarioId: action.sourceScenarioId })
        : state;

    case 'workingCleared':
      return withWorking(state, EMPTY_WORKING);

    default:
      return unreachable(action, state);
  }
}

/**
 * Compile-time exhaustiveness: a new action type fails to compile here until the switch handles
 * it. At runtime an unknown action leaves the state unchanged.
 */
function unreachable(_action: never, state: AppState): AppState {
  return state;
}

/** Own-property test, so ids such as `__proto__` or `toString` never hit the prototype chain. */
function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function findApplianceIndex(state: AppState, id: ApplianceId): number {
  return state.data.appliances.findIndex((appliance) => appliance.id === id);
}

function hasScenario(state: AppState, id: string): boolean {
  return state.data.scenarios.some((scenario) => scenario.id === id);
}

function applianceIdSet(state: AppState): ReadonlySet<ApplianceId> {
  return new Set(state.data.appliances.map((appliance) => appliance.id));
}

/** Replaces `data`; keeps the state identity when nothing changes. */
function withData(state: AppState, data: PersistedData): AppState {
  if (data === state.data) return state;
  return { ...state, data, dataOrigin: 'local' };
}

/**
 * Every Appliance action changes the list and clears `isDemoData` in the same update
 * (26.10, A-36).
 */
function withApplianceChange(state: AppState, appliances: readonly Appliance[]): AppState {
  return withData(state, { ...state.data, appliances, isDemoData: false });
}

/** Replaces `working`; keeps the state identity when nothing changes. */
function withWorking(state: AppState, working: WorkingScenario): AppState {
  if (working === state.working && state.dataOrigin === 'local') return state;
  return { ...state, working, dataOrigin: 'local' };
}

function updateScenario(
  state: AppState,
  id: string,
  change: (scenario: Scenario) => Scenario
): AppState {
  let found = false;
  const scenarios = state.data.scenarios.map((scenario) => {
    if (scenario.id !== id) return scenario;
    found = true;
    return change(scenario);
  });
  return found ? withData(state, { ...state.data, scenarios }) : state;
}

/**
 * Copies an override map, dropping keys of unknown Appliances (orphans, 19.3, DP-12) and empty
 * override objects (17.12). Only the four allowed fields are copied (D-2), so the result shares
 * nothing with the input.
 */
function copyOverrides(
  overrides: OverrideMap,
  applianceIds: ReadonlySet<ApplianceId>
): OverrideMap {
  const entries: [ApplianceId, ApplianceOverride][] = [];
  for (const [id, override] of Object.entries(overrides)) {
    if (!applianceIds.has(id)) continue;
    const copy = compactOverride(override);
    if (copy !== null) entries.push([id, copy]);
  }
  return Object.fromEntries(entries);
}

/** Keeps only defined allowed fields; `null` when none is left. */
function compactOverride(candidate: {
  readonly hoursPerDay?: number | undefined;
  readonly daysPerPeriod?: number | undefined;
  readonly quantity?: number | undefined;
  readonly isExcluded?: boolean | undefined;
}): ApplianceOverride | null {
  const { hoursPerDay, daysPerPeriod, quantity, isExcluded } = candidate;
  const compact: ApplianceOverride = {
    ...(hoursPerDay === undefined ? {} : { hoursPerDay }),
    ...(daysPerPeriod === undefined ? {} : { daysPerPeriod }),
    ...(quantity === undefined ? {} : { quantity }),
    ...(isExcluded === undefined ? {} : { isExcluded }),
  };
  return Object.keys(compact).length === 0 ? null : compact;
}

/**
 * The delete cascade as one update (3.3, D-3, 19.4): the Appliance, its override in every
 * Scenario, and its override and invalid-input entries in the Working_Scenario. Scenarios left
 * without overrides stay. Scenarios and `working` that do not mention the id keep their identity.
 */
function deleteAppliance(state: AppState, id: ApplianceId): AppState {
  if (findApplianceIndex(state, id) < 0) return state;

  let scenariosChanged = false;
  const scenarios = state.data.scenarios.map((scenario) => {
    if (!hasOwn(scenario.applianceOverrides, id)) return scenario;
    scenariosChanged = true;
    return { ...scenario, applianceOverrides: omitKey(scenario.applianceOverrides, id) };
  });

  const { working } = state;
  const workingChanged = hasOwn(working.overrides, id) || hasOwn(working.invalidInputs, id);

  const data: PersistedData = {
    ...state.data,
    appliances: state.data.appliances.filter((appliance) => appliance.id !== id),
    scenarios: scenariosChanged ? scenarios : state.data.scenarios,
    isDemoData: false,
  };
  return {
    ...state,
    data,
    dataOrigin: 'local',
    working: workingChanged
      ? {
          ...working,
          overrides: omitKey(working.overrides, id),
          invalidInputs: omitKey(working.invalidInputs, id),
        }
      : working,
  };
}

/** A copy of `record` without `key`, built with own data properties. */
function omitKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([entryKey]) => entryKey !== key));
}

/** Sets or removes one override entry; an empty override object is removed (17.12). */
function withOverrideEntry(
  overrides: OverrideMap,
  applianceId: ApplianceId,
  override: ApplianceOverride | null
): OverrideMap {
  if (override === null) {
    return hasOwn(overrides, applianceId) ? omitKey(overrides, applianceId) : overrides;
  }
  // Spread keeps the entry's position and defines own properties, even for the id `__proto__`.
  return { ...overrides, [applianceId]: override };
}

/** Sets or removes one invalid-input entry; an appliance record left empty is removed. */
function withInvalidEntry(
  invalidInputs: InvalidInputs,
  applianceId: ApplianceId,
  field: OverridableNumericField,
  entry: InvalidOverrideInput | null
): InvalidInputs {
  const current: InvalidFields = hasOwn(invalidInputs, applianceId)
    ? (invalidInputs[applianceId] ?? {})
    : {};
  if (entry === null && !hasOwn(current, field)) return invalidInputs;

  const fields: InvalidFields = Object.fromEntries(
    Object.entries(current).filter(([key]) => key !== field)
  );
  if (entry !== null) fields[field] = entry;

  if (Object.keys(fields).length === 0) return omitKey(invalidInputs, applianceId);
  return { ...invalidInputs, [applianceId]: fields };
}

function currentOverride(overrides: OverrideMap, applianceId: ApplianceId): ApplianceOverride {
  return hasOwn(overrides, applianceId) ? (overrides[applianceId] ?? {}) : {};
}

/**
 * Valid numeric input (15.3, 15.5, 17.12, A-27): a value equal to the Baseline removes the field,
 * any other value sets it, and the field's invalid entry is cleared. Other fields are untouched.
 */
function setWorkingOverride(
  state: AppState,
  action: Extract<AppAction, { type: 'workingOverrideSet' }>
): AppState {
  const { applianceId, field, value, baselineValue } = action;
  if (findApplianceIndex(state, applianceId) < 0) return state;

  const existing = currentOverride(state.working.overrides, applianceId);
  const edited = compactOverride({
    ...existing,
    [field]: value === baselineValue ? undefined : value,
  });

  return withWorking(state, {
    ...state.working,
    overrides: withOverrideEntry(state.working.overrides, applianceId, edited),
    invalidInputs: withInvalidEntry(state.working.invalidInputs, applianceId, field, null),
  });
}

/** Invalid input (15.6, 15.12): only `invalidInputs` changes; valid overrides stay. */
function setWorkingInvalid(
  state: AppState,
  action: Extract<AppAction, { type: 'workingInputInvalid' }>
): AppState {
  const { applianceId, field, raw, message } = action;
  if (findApplianceIndex(state, applianceId) < 0) return state;

  return withWorking(state, {
    ...state.working,
    invalidInputs: withInvalidEntry(state.working.invalidInputs, applianceId, field, {
      raw,
      message,
    }),
  });
}

/** Excluding stores `isExcluded: true`; including removes it (design §5.6, 15.10). */
function setWorkingExclusion(
  state: AppState,
  applianceId: ApplianceId,
  isExcluded: boolean
): AppState {
  if (findApplianceIndex(state, applianceId) < 0) return state;

  const existing = currentOverride(state.working.overrides, applianceId);
  const edited = compactOverride({ ...existing, isExcluded: isExcluded ? true : undefined });

  return withWorking(state, {
    ...state.working,
    overrides: withOverrideEntry(state.working.overrides, applianceId, edited),
  });
}
