/**
 * Property tests of Simulator state handling (Task 16.2; design §5.6, §6.1, §6.3, §6.3.1, §13.3;
 * requirements 15.3, 15.5, 15.6, 15.8, 15.12, 16.10, 17.10, 17.12, 29.13; decisions D-2, D-17,
 * OD-20).
 *
 * Property 22 checks single edits of the Working_Scenario together with the resulting
 * `selectSimulatorView`. Property 23 runs random Simulator command sequences with `fc.commands`
 * against a model and the real reducer.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { appReducer } from '@/app/state/app-reducer';
import type { AppAction } from '@/app/state/app-actions';
import type { AppState } from '@/app/state/app-state';
import { createInitialState } from '@/app/state/initial-state';
import { selectSimulatorView } from '@/app/state/simulator-view';
import { compareScenario, compareScenarios } from '@/domain/calculations';
import { createScenario } from '@/domain/factories';
import type { Appliance } from '@/domain/models/appliance';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { MAX_SCENARIOS } from '@/domain/models/limits';
import {
  OVERRIDABLE_FIELDS,
  type OverridableNumericField,
  type Scenario,
} from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import {
  PROPERTY_NUM_RUNS,
  arbDaysPerPeriod,
  arbHoursPerDay,
  arbQuantity,
  arbSimulatorCommand,
  type SimulatorCommandSpec,
} from '../../support/arbitraries';
import {
  NUMERIC_FIELDS,
  arbAppState,
  arbAppStateWithAppliances,
  deepFreeze,
  withoutKey,
} from './state-helpers';

const hasOwn = (record: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

// ---------------------------------------------------------------------------------------------
// Property 22
// ---------------------------------------------------------------------------------------------

type Edit =
  | {
      readonly kind: 'valid';
      readonly applianceId: string;
      readonly field: OverridableNumericField;
      readonly value: number;
      readonly baselineValue: number;
    }
  | {
      readonly kind: 'invalid';
      readonly applianceId: string;
      readonly field: OverridableNumericField;
      readonly raw: string;
      readonly message: string;
    };

interface EditCase {
  readonly state: AppState;
  readonly edit: Edit;
}

function arbValueFor(
  field: OverridableNumericField,
  billingPeriodDays: number
): fc.Arbitrary<number> {
  if (field === 'hoursPerDay') return arbHoursPerDay;
  if (field === 'daysPerPeriod') return arbDaysPerPeriod(billingPeriodDays);
  return arbQuantity;
}

/**
 * Seeds an existing override and invalid entry for the edited field, so the edit has something
 * to replace or remove.
 */
function seedField(state: AppState, id: string, field: OverridableNumericField): AppState {
  const { working } = state;
  return {
    ...state,
    working: {
      ...working,
      overrides: { ...working.overrides, [id]: { ...working.overrides[id], [field]: 1 } },
      invalidInputs: {
        ...working.invalidInputs,
        [id]: { ...working.invalidInputs[id], [field]: { raw: 'old', message: 'old message' } },
      },
    },
  };
}

const arbEditCase: fc.Arbitrary<EditCase> = arbAppStateWithAppliances.chain((generated) =>
  fc
    .record({
      appliance: fc.constantFrom(...generated.data.appliances),
      field: fc.constantFrom(...NUMERIC_FIELDS),
      isValid: fc.boolean(),
      isBaselineValue: fc.boolean(),
      isSeeded: fc.boolean(),
      isBroken: fc.integer({ min: 0, max: 9 }).map((n) => n === 0),
      raw: fc.string({ maxLength: 12 }),
      message: fc.string({ minLength: 1, maxLength: 30 }),
    })
    .chain((parts) => {
      const { appliance, field } = parts;
      const baseState = parts.isSeeded ? seedField(generated, appliance.id, field) : generated;
      // A failing Baseline (negative tariff) makes the `unavailable` state reachable.
      const state: AppState = parts.isBroken
        ? {
            ...baseState,
            data: {
              ...baseState.data,
              settings: { ...baseState.data.settings, tariffPerKwh: -1 },
            },
          }
        : baseState;
      const baselineValue = appliance[field];
      const arbValue = parts.isBaselineValue
        ? fc.constant(baselineValue)
        : arbValueFor(field, state.data.settings.billingPeriodDays);
      return arbValue.map((value): EditCase => {
        const edit: Edit = parts.isValid
          ? { kind: 'valid', applianceId: appliance.id, field, value, baselineValue }
          : {
              kind: 'invalid',
              applianceId: appliance.id,
              field,
              raw: parts.raw,
              message: parts.message,
            };
        return { state, edit };
      });
    })
);

function hasInvalidEntry(state: AppState): boolean {
  return Object.values(state.working.invalidInputs).some(
    (fields) => Object.keys(fields).length > 0
  );
}

/** The three-state rule of design §6.3 (OD-20), written out from the specification. */
function expectSimulatorViewFollowsSpec(state: AppState): void {
  const { appliances, settings } = state.data;
  const view = selectSimulatorView(state);
  const baseline = compareScenarios(appliances, [], settings);
  const comparison = compareScenario(appliances, state.working.overrides, settings);
  if (hasInvalidEntry(state) && baseline.ok) {
    expect(view).toStrictEqual({
      kind: 'invalidInputs',
      baseline: baseline.value.baseline,
      canSave: false,
    });
  } else if (!hasInvalidEntry(state) && comparison.ok) {
    expect(view).toStrictEqual({ kind: 'ready', comparison: comparison.value, canSave: true });
  } else {
    expect(view.kind).toBe('unavailable');
    expect(view.canSave).toBe(false);
    expect(Object.keys(view).sort()).toEqual(['canSave', 'error', 'kind']);
  }
  // No simulated value is exposed unless the view is ready and there is no invalid entry.
  if (hasInvalidEntry(state)) expect(view.kind).not.toBe('ready');
  if (view.kind !== 'ready') {
    const keys = view.kind === 'invalidInputs' ? Object.keys(view.baseline) : [];
    expect([...Object.keys(view), ...keys].filter((key) => SIMULATED_FIELD.test(key))).toEqual([]);
  }
}

/** Field names that would carry a simulated, difference, saved or percentage value (16.10). */
const SIMULATED_FIELD = /simulated|difference|saved|percentage/i;

function expectOnlyAllowedOverrideKeys(state: AppState): void {
  for (const override of Object.values(state.working.overrides)) {
    expect(Object.keys(override).length).toBeGreaterThan(0);
    for (const key of Object.keys(override)) {
      expect((OVERRIDABLE_FIELDS as readonly string[]).includes(key)).toBe(true);
    }
  }
}

describe('Property 22: Simulator edits change only the edited field and invalid input hides all results', () => {
  // Feature: plugwise, Property 22: Simulator edits change only the edited field and invalid input hides all results
  // **Validates: Requirements 15.3, 15.6, 15.12, 16.10, 17.10, 17.12**
  it('edits one field, tracks invalid entries, and derives the three-state view', () => {
    let runs = 0;
    const seen = { removedByBaseline: 0, set: 0, invalid: 0, cleared: 0, unavailable: 0, ready: 0 };
    fc.assert(
      fc.property(arbEditCase, ({ state, edit }) => {
        runs += 1;
        deepFreeze(state);
        const { applianceId: id, field } = edit;
        const before = state.working;
        const action: AppAction =
          edit.kind === 'valid'
            ? {
                type: 'workingOverrideSet',
                applianceId: id,
                field,
                value: edit.value,
                baselineValue: edit.baselineValue,
              }
            : {
                type: 'workingInputInvalid',
                applianceId: id,
                field,
                raw: edit.raw,
                message: edit.message,
              };
        const next = appReducer(state, action);
        const after = next.working;

        // Nothing outside the Working_Scenario changes, and its other fields stay as they were.
        expect(next.data).toBe(state.data);
        expect(after.sourceScenarioId).toBe(before.sourceScenarioId);
        expect(after.resetCounter).toBe(before.resetCounter);
        // Entries of other Appliances are untouched.
        expect(withoutKey(after.overrides, id)).toEqual(withoutKey(before.overrides, id));
        expect(withoutKey(after.invalidInputs, id)).toEqual(withoutKey(before.invalidInputs, id));
        // Other fields of this Appliance are untouched.
        const otherInvalid = (record: AppState['working']['invalidInputs']): unknown =>
          Object.fromEntries(Object.entries(record[id] ?? {}).filter(([key]) => key !== field));
        expect(otherInvalid(after.invalidInputs)).toEqual(otherInvalid(before.invalidInputs));

        if (edit.kind === 'valid') {
          const expected: Record<string, unknown> = { ...before.overrides[id] };
          if (edit.value === edit.baselineValue) {
            delete expected[field];
            seen.removedByBaseline += 1;
          } else {
            expected[field] = edit.value;
            seen.set += 1;
          }
          if (Object.keys(expected).length === 0) {
            // An override left empty is removed (17.12).
            expect(hasOwn(after.overrides, id)).toBe(false);
          } else {
            expect(after.overrides[id]).toEqual(expected);
          }
          // The field's invalid entry is cleared, and an emptied record is removed.
          expect(after.invalidInputs[id]?.[field]).toBeUndefined();
          if (hasOwn(before.invalidInputs, id)) seen.cleared += 1;
          expect(Object.values(after.invalidInputs).every((f) => Object.keys(f).length > 0)).toBe(
            true
          );
        } else {
          seen.invalid += 1;
          expect(after.overrides).toBe(before.overrides);
          expect(after.invalidInputs[id]?.[field]).toEqual({
            raw: edit.raw,
            message: edit.message,
          });
        }
        expectOnlyAllowedOverrideKeys(next);
        expectSimulatorViewFollowsSpec(next);
        if (selectSimulatorView(next).kind === 'unavailable') seen.unavailable += 1;
        if (selectSimulatorView(next).kind === 'ready') seen.ready += 1;
        if (edit.kind === 'invalid') {
          // Invalid input never yields a ready view, whatever was computed before (16.10).
          expect(selectSimulatorView(next).kind).not.toBe('ready');
          expect(selectSimulatorView(next).canSave).toBe(false);
        }
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    expect(seen.set).toBeGreaterThan(0);
    expect(seen.removedByBaseline).toBeGreaterThan(0);
    expect(seen.invalid).toBeGreaterThan(0);
    expect(seen.cleared).toBeGreaterThan(0);
    expect(seen.ready).toBeGreaterThan(0);
    expect(seen.unavailable).toBeGreaterThan(0);
  });

  it('shows the Baseline-only view for an invalid edit and a ready view once it is fixed', () => {
    const start = createInitialState(DEMO_DATA);
    const invalid = appReducer(start, {
      type: 'workingInputInvalid',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      raw: 'abc',
      message: 'Enter a number.',
    });
    expect(invalid.working.overrides).toBe(start.working.overrides);
    expect(selectSimulatorView(invalid).kind).toBe('invalidInputs');
    const fixed = appReducer(invalid, {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      value: 4,
      baselineValue: 8,
    });
    expect(fixed.working.invalidInputs).toEqual({});
    expect(fixed.working.overrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
    expect(selectSimulatorView(fixed).kind).toBe('ready');
    const back = appReducer(fixed, {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      value: 8,
      baselineValue: 8,
    });
    expect(back.working.overrides).toEqual({});
  });
});

// ---------------------------------------------------------------------------------------------
// Property 23
// ---------------------------------------------------------------------------------------------

interface SimulatorModel {
  readonly initialAppliances: readonly Appliance[];
  readonly initialSettings: ElectricitySettings;
  readonly initialIsDemoData: boolean;
  /** What every saved Scenario must equal now: a deep copy taken at save or update time. */
  readonly saved: Map<string, Scenario>;
  nextId: number;
}

interface SimulatorReal {
  state: AppState;
}

const executed: Record<SimulatorCommandSpec['kind'], number> = {
  setValue: 0,
  setInvalidValue: 0,
  toggleInclude: 0,
  reset: 0,
  saveAsNew: 0,
  update: 0,
  openScenario: 0,
  leave: 0,
};
const effective = { saved: 0, updated: 0, opened: 0 };

function dispatch(real: SimulatorReal, action: AppAction): void {
  real.state = deepFreeze(appReducer(real.state, action));
}

function findAppliance(real: SimulatorReal, id: string): Appliance {
  const appliance = real.state.data.appliances.find((candidate) => candidate.id === id);
  if (appliance === undefined) throw new Error(`Appliance ${id} must exist`);
  return appliance;
}

/** Service-level behavior of the Simulator commands (design §5.6) on top of the reducer. */
function runCommand(spec: SimulatorCommandSpec, model: SimulatorModel, real: SimulatorReal): void {
  executed[spec.kind] += 1;
  const { working, data } = real.state;
  switch (spec.kind) {
    case 'setValue':
      dispatch(real, {
        type: 'workingOverrideSet',
        applianceId: spec.applianceId,
        field: spec.field,
        value: spec.value,
        baselineValue: findAppliance(real, spec.applianceId)[spec.field],
      });
      break;
    case 'setInvalidValue':
      dispatch(real, {
        type: 'workingInputInvalid',
        applianceId: spec.applianceId,
        field: spec.field,
        raw: spec.raw,
        message: 'Enter a valid number.',
      });
      break;
    case 'toggleInclude':
      dispatch(real, {
        type: 'workingExclusionSet',
        applianceId: spec.applianceId,
        isExcluded: working.overrides[spec.applianceId]?.isExcluded !== true,
      });
      break;
    case 'reset':
      dispatch(real, { type: 'workingReset' });
      break;
    case 'saveAsNew': {
      // Saving needs a ready view and a free Scenario slot (15.12, 17.13).
      if (!selectSimulatorView(real.state).canSave || data.scenarios.length >= MAX_SCENARIOS) break;
      const created = createScenario(
        { name: spec.name, description: '' },
        new Set(data.scenarios.map((scenario) => scenario.id)),
        () => {
          model.nextId += 1;
          return `saved-${model.nextId}`;
        },
        () => new Date(Date.UTC(2025, 0, 1) + model.nextId * 1000)
      );
      dispatch(real, { type: 'scenarioCreated', scenario: created });
      dispatch(real, {
        type: 'scenarioOverridesSaved',
        id: created.id,
        overrides: working.overrides,
      });
      dispatch(real, { type: 'workingLinked', sourceScenarioId: created.id });
      model.saved.set(created.id, {
        ...structuredClone(created),
        applianceOverrides: structuredClone(working.overrides),
      });
      effective.saved += 1;
      // The stored copy shares nothing with the Working_Scenario (15.8).
      const stored = real.state.data.scenarios.find((scenario) => scenario.id === created.id);
      expect(stored?.applianceOverrides).not.toBe(working.overrides);
      for (const [id, override] of Object.entries(stored?.applianceOverrides ?? {})) {
        expect(override).not.toBe(working.overrides[id]);
      }
      break;
    }
    case 'update': {
      const id = working.sourceScenarioId;
      const current = id === null ? undefined : model.saved.get(id);
      if (id === null || current === undefined || !selectSimulatorView(real.state).canSave) break;
      dispatch(real, { type: 'scenarioOverridesSaved', id, overrides: working.overrides });
      model.saved.set(id, { ...current, applianceOverrides: structuredClone(working.overrides) });
      effective.updated += 1;
      break;
    }
    case 'openScenario': {
      const scenario = data.scenarios[spec.scenarioIndex % Math.max(data.scenarios.length, 1)];
      if (scenario === undefined) break;
      dispatch(real, {
        type: 'workingLoaded',
        sourceScenarioId: scenario.id,
        overrides: scenario.applianceOverrides,
      });
      effective.opened += 1;
      break;
    }
    case 'leave':
      dispatch(real, { type: 'workingCleared' });
      break;
  }
  expectBaselineAndScenariosMatchModel(model, real);
}

function expectBaselineAndScenariosMatchModel(model: SimulatorModel, real: SimulatorReal): void {
  const { data } = real.state;
  expect(data.appliances).toEqual(model.initialAppliances);
  expect(data.settings).toEqual(model.initialSettings);
  expect(data.isDemoData).toBe(model.initialIsDemoData);
  expect(data.scenarios.map((scenario) => scenario.id).sort()).toEqual(
    [...model.saved.keys()].sort()
  );
  for (const scenario of data.scenarios) {
    expect(scenario).toEqual(model.saved.get(scenario.id));
  }
  expectOnlyAllowedOverrideKeys(real.state);
}

const arbSimulatorRun = arbAppState.chain((state) =>
  arbSimulatorCommand<SimulatorModel, SimulatorReal>(
    state.data.appliances,
    { run: runCommand },
    { maxCommands: 25 },
    state.data.settings.billingPeriodDays
  ).map((commands) => ({ state, commands }))
);

describe('Property 23: The Simulator never changes the Baseline', () => {
  // Feature: plugwise, Property 23: The Simulator never changes the Baseline
  // **Validates: Requirements 15.5, 15.8, 29.13**
  it('keeps Appliances, Settings and saved Scenarios intact over any command sequence', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbSimulatorRun, ({ state, commands }) => {
        runs += 1;
        const initial = deepFreeze(state);
        const model: SimulatorModel = {
          initialAppliances: structuredClone(initial.data.appliances),
          initialSettings: structuredClone(initial.data.settings),
          initialIsDemoData: initial.data.isDemoData,
          saved: new Map(initial.data.scenarios.map((s) => [s.id, structuredClone(s)])),
          nextId: 0,
        };
        const real: SimulatorReal = { state: initial };
        fc.modelRun(() => ({ model, real }), commands);
        expectBaselineAndScenariosMatchModel(model, real);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs).toBeGreaterThanOrEqual(100);
    for (const kind of Object.keys(executed) as SimulatorCommandSpec['kind'][]) {
      expect(executed[kind], kind).toBeGreaterThan(0);
    }
    expect(effective.saved).toBeGreaterThan(0);
    expect(effective.updated).toBeGreaterThan(0);
    expect(effective.opened).toBeGreaterThan(0);
  });
});
