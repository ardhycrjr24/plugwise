/**
 * Tests of the root reducer (Task 16.2; design §5.6, §6.1, §6.4, §6.6, §13.4; requirements 1.4,
 * 2.2, 2.6, 3.2, 3.3, 4.1, 4.2, 4.4, 7.7, 7.10, 7.12, 7.13, 17.3, 17.4, 17.6, 19.4, 26.10).
 *
 * Properties 14, 15, 16, 17 and 33 run on random application states. Unit tests cover the
 * 200-Appliance and 50-Scenario limits, actions that name unknown ids, reference preservation
 * where the reducer defines it, copy independence and immutability.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { appReducer } from '@/app/state/app-reducer';
import type { AppAction } from '@/app/state/app-actions';
import type { AppState } from '@/app/state/app-state';
import { EMPTY_WORKING, createInitialState } from '@/app/state/initial-state';
import { checkBillingPeriodReduction } from '@/domain/calculations';
import { collectTakenApplianceIds, createAppliance, createDuplicateName } from '@/domain/factories';
import type { Appliance } from '@/domain/models/appliance';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { PersistedData } from '@/domain/models/data-set';
import { MAX_APPLIANCES, MAX_SCENARIOS } from '@/domain/models/limits';
import type { OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import {
  PROPERTY_NUM_RUNS,
  arbAppliance,
  arbBillingPeriodDays,
  arbName,
  arbOverrideMapWithOrphans,
  arbSettings,
  arbTariff,
} from '../../support/arbitraries';
import { arbAppState, arbAppStateWithAppliances, deepFreeze, withoutKey } from './state-helpers';

const hasOwn = (record: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

const baseAppliance: Appliance = DEMO_DATA.appliances[0] as Appliance;

function makeAppliance(id: string, overrides: Partial<Appliance> = {}): Appliance {
  return { ...baseAppliance, id, ...overrides };
}

function makeScenario(id: string, applianceOverrides: OverrideMap = {}): Scenario {
  return {
    id,
    name: `Scenario ${id}`,
    description: 'desc',
    applianceOverrides,
    createdAt: '2025-01-01T00:00:00.000Z',
  };
}

/** Demo data with two Scenarios, and a Working_Scenario that touches two Appliances. */
function richState(): AppState {
  return {
    data: {
      ...DEMO_DATA,
      scenarios: [
        makeScenario('s1', { 'demo-ac': { hoursPerDay: 4 }, 'demo-laptop': { isExcluded: true } }),
        makeScenario('s2', { 'demo-ac': { quantity: 2 } }),
      ],
    },
    dataOrigin: 'startup',
    dataGeneration: 3,
    working: {
      sourceScenarioId: 's1',
      overrides: { 'demo-ac': { quantity: 2 }, 'demo-laptop': { isExcluded: true } },
      invalidInputs: { 'demo-laptop': { hoursPerDay: { raw: 'x', message: 'bad' } } },
      resetCounter: 2,
    },
    persistence: 'normal',
  };
}

function stateWithLists(
  appliances: readonly Appliance[],
  scenarios: readonly Scenario[]
): AppState {
  return createInitialState({ ...DEMO_DATA, appliances, scenarios });
}

/** Counts executions of a property so the test can prove at least 100 runs (design §13.3, OD-11). */
function counter(): { next(): void; readonly value: number } {
  let value = 0;
  return {
    next: () => {
      value += 1;
    },
    get value() {
      return value;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Property 14
// ---------------------------------------------------------------------------------------------

interface AddCase {
  readonly state: AppState;
  readonly mode: 'add' | 'duplicate';
  readonly copy: Appliance;
  readonly source: Appliance | null;
}

/** States below the limit with a new or duplicated Appliance built by the domain factories. */
const arbAddCase: fc.Arbitrary<AddCase> = arbAppState
  .filter((state) => state.data.appliances.length < MAX_APPLIANCES)
  .chain((state) =>
    fc
      .record({
        wantsDuplicate: fc.boolean(),
        fresh: arbAppliance(state.data.settings.billingPeriodDays),
        sourceIndex: fc.nat(MAX_APPLIANCES),
        // How many already-taken ids the injected generator returns before a fresh one.
        collisions: fc.integer({ min: 0, max: 3 }),
      })
      .map(({ wantsDuplicate, fresh, sourceIndex, collisions }): AddCase => {
        const { appliances, scenarios } = state.data;
        const taken = collectTakenApplianceIds(appliances, scenarios, state.working.overrides);
        const candidates = [...taken].slice(0, collisions);
        let calls = 0;
        const newId = (): string => {
          const index = calls;
          calls += 1;
          return candidates[index] ?? `fresh-${index}`;
        };
        const source =
          wantsDuplicate && appliances.length > 0
            ? (appliances[sourceIndex % appliances.length] ?? null)
            : null;
        const fields =
          source === null ? fresh : { ...source, name: createDuplicateName(source.name) };
        return {
          state,
          mode: source === null ? 'add' : 'duplicate',
          copy: createAppliance(fields, taken, newId),
          source,
        };
      })
  );

describe('Property 14: Adding and duplicating Appliances touch only the new record', () => {
  // Feature: plugwise, Property 14: Adding and duplicating Appliances touch only the new record
  // **Validates: Requirements 1.4, 4.1, 4.2, 4.4, 26.10**
  it('adds exactly one record and leaves every other part unchanged', () => {
    const runs = counter();
    const sawMode = { add: 0, duplicate: 0 };
    fc.assert(
      fc.property(arbAddCase, ({ state, mode, copy, source }) => {
        runs.next();
        sawMode[mode] += 1;
        deepFreeze(state);
        deepFreeze(copy);
        const before = state.data.appliances;
        const action: AppAction =
          source === null
            ? { type: 'applianceAdded', appliance: copy }
            : { type: 'applianceDuplicated', sourceId: source.id, copy };
        const next = appReducer(state, action);

        expect(next.data.appliances).toHaveLength(before.length + 1);
        // The new id collides with no Appliance id and no override key anywhere.
        expect(before.some((appliance) => appliance.id === copy.id)).toBe(false);
        for (const scenario of state.data.scenarios) {
          expect(hasOwn(scenario.applianceOverrides, copy.id)).toBe(false);
        }
        expect(hasOwn(state.working.overrides, copy.id)).toBe(false);
        // Position: appended for add, right after the source for duplicate (DP-8).
        const position = source === null ? before.length : before.indexOf(source) + 1;
        expect(next.data.appliances[position]).toEqual(copy);
        // Every existing Appliance is unchanged and keeps its relative order.
        const withoutNew = next.data.appliances.filter((_, index) => index !== position);
        expect(withoutNew).toEqual(before);
        if (source !== null) {
          const { id: sourceId, name: sourceName, ...sourceRest } = source;
          const { id: copyId, name: copyName, ...copyRest } = copy;
          expect(copyId).not.toBe(sourceId);
          expect(copyName).toBe(createDuplicateName(sourceName));
          expect(copyRest).toEqual(sourceRest);
          expect(Object.keys(copyRest).sort()).toEqual(Object.keys(sourceRest).sort());
        }
        // Scenario overrides, settings and the Working_Scenario are untouched; no override is made.
        expect(next.data.scenarios).toEqual(state.data.scenarios);
        expect(next.data.settings).toEqual(state.data.settings);
        expect(next.working).toEqual(state.working);
        for (const scenario of next.data.scenarios) {
          expect(hasOwn(scenario.applianceOverrides, copy.id)).toBe(false);
        }
        expect(hasOwn(next.working.overrides, copy.id)).toBe(false);
        expect(next.data.isDemoData).toBe(false);
        expect(next.dataOrigin).toBe('local');
        expect(next.persistence).toBe(state.persistence);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs.value).toBeGreaterThanOrEqual(100);
    expect(sawMode.add).toBeGreaterThan(0);
    expect(sawMode.duplicate).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 15
// ---------------------------------------------------------------------------------------------

type EditCase =
  | { readonly kind: 'update'; readonly state: AppState; readonly replacement: Appliance }
  | { readonly kind: 'delete'; readonly state: AppState; readonly id: string };

/** Adds override and invalid-input entries for `id`, so the delete cascade has work to do. */
function seedCascade(state: AppState, id: string): AppState {
  const scenarios = state.data.scenarios.map((scenario, index) => {
    if (index === 0) return { ...scenario, applianceOverrides: { [id]: { quantity: 2 } } };
    if (index % 2 === 0) {
      return {
        ...scenario,
        applianceOverrides: { ...scenario.applianceOverrides, [id]: { quantity: 3 } },
      };
    }
    return scenario;
  });
  return {
    ...state,
    data: { ...state.data, scenarios },
    working: {
      ...state.working,
      overrides: { ...state.working.overrides, [id]: { isExcluded: true } },
      invalidInputs: {
        ...state.working.invalidInputs,
        [id]: { hoursPerDay: { raw: 'x', message: 'bad' } },
      },
    },
  };
}

const arbEditCase: fc.Arbitrary<EditCase> = arbAppStateWithAppliances.chain((state) =>
  fc
    .record({
      isUpdate: fc.boolean(),
      index: fc.nat(MAX_APPLIANCES),
      replacement: arbAppliance(state.data.settings.billingPeriodDays),
      seed: fc.boolean(),
    })
    .map(({ isUpdate, index, replacement, seed }): EditCase => {
      const target = state.data.appliances[index % state.data.appliances.length] as Appliance;
      if (isUpdate)
        return { kind: 'update', state, replacement: { ...replacement, id: target.id } };
      return { kind: 'delete', state: seed ? seedCascade(state, target.id) : state, id: target.id };
    })
);

describe('Property 15: Editing and deleting Appliances follow the cascade rules', () => {
  // Feature: plugwise, Property 15: Editing and deleting Appliances follow the cascade rules
  // **Validates: Requirements 2.2, 2.6, 3.2, 3.3, 19.4, 26.10**
  it('updates only the target, and deletes it with its overrides in one step', () => {
    const runs = counter();
    const sawKind = { update: 0, delete: 0 };
    fc.assert(
      fc.property(arbEditCase, (editCase) => {
        runs.next();
        sawKind[editCase.kind] += 1;
        const { state } = editCase;
        deepFreeze(state);
        const before = state.data.appliances;
        if (editCase.kind === 'update') {
          const { replacement } = editCase;
          deepFreeze(replacement);
          const next = appReducer(state, { type: 'applianceUpdated', appliance: replacement });
          const position = before.findIndex((appliance) => appliance.id === replacement.id);
          expect(next.data.appliances).toHaveLength(before.length);
          expect(next.data.appliances[position]).toEqual(replacement);
          expect(next.data.appliances.map((appliance) => appliance.id)).toEqual(
            before.map((appliance) => appliance.id)
          );
          expect(next.data.appliances.filter((_, index) => index !== position)).toEqual(
            before.filter((_, index) => index !== position)
          );
          expect(next.data.scenarios).toEqual(state.data.scenarios);
          expect(next.working).toEqual(state.working);
          expect(next.data.settings).toEqual(state.data.settings);
          expect(next.data.isDemoData).toBe(false);
          expect(next.dataOrigin).toBe('local');
          return;
        }
        const { id } = editCase;
        const next = appReducer(state, { type: 'applianceDeleted', id });
        expect(next.data.appliances).toEqual(before.filter((appliance) => appliance.id !== id));
        expect(next.data.scenarios).toHaveLength(state.data.scenarios.length);
        next.data.scenarios.forEach((scenario, index) => {
          const old = state.data.scenarios[index] as Scenario;
          expect(scenario.id).toBe(old.id);
          expect(scenario.name).toBe(old.name);
          expect(scenario.description).toBe(old.description);
          expect(scenario.createdAt).toBe(old.createdAt);
          expect(hasOwn(scenario.applianceOverrides, id)).toBe(false);
          expect(scenario.applianceOverrides).toEqual(withoutKey(old.applianceOverrides, id));
        });
        expect(hasOwn(next.working.overrides, id)).toBe(false);
        expect(hasOwn(next.working.invalidInputs, id)).toBe(false);
        expect(next.working.overrides).toEqual(withoutKey(state.working.overrides, id));
        expect(next.working.invalidInputs).toEqual(withoutKey(state.working.invalidInputs, id));
        expect(next.working.sourceScenarioId).toBe(state.working.sourceScenarioId);
        expect(next.working.resetCounter).toBe(state.working.resetCounter);
        expect(next.data.settings).toEqual(state.data.settings);
        expect(next.data.isDemoData).toBe(false);
        expect(next.dataOrigin).toBe('local');
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs.value).toBeGreaterThanOrEqual(100);
    expect(sawKind.update).toBeGreaterThan(0);
    expect(sawKind.delete).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 16
// ---------------------------------------------------------------------------------------------

/** Largest `daysPerPeriod` among Appliances, Scenario overrides and Working overrides. */
function largestDaysInUse(state: AppState): number {
  const overrideMaps = [
    state.working.overrides,
    ...state.data.scenarios.map((scenario) => scenario.applianceOverrides),
  ];
  const days = [
    1,
    ...state.data.appliances.map((appliance) => appliance.daysPerPeriod),
    ...overrideMaps.flatMap((map) =>
      Object.values(map).map((override) => override.daysPerPeriod ?? 1)
    ),
  ];
  return Math.max(...days);
}

const arbSettingsChange: fc.Arbitrary<{ state: AppState; settings: ElectricitySettings }> =
  arbAppState.chain((state) =>
    fc
      .record({
        billingPeriodDays: fc.integer({ min: largestDaysInUse(state), max: 366 }),
        tariffPerKwh: arbTariff,
        isExampleTariff: fc.boolean(),
      })
      .map((fields) => ({ state, settings: { ...fields, currency: 'IDR' as const } }))
  );

describe('Property 16: Billing-period changes never alter usage data', () => {
  // Feature: plugwise, Property 16: Billing-period changes never alter usage data
  // **Validates: Requirements 7.10**
  it('keeps every Appliance and every override deep-equal after settingsSaved', () => {
    const runs = counter();
    fc.assert(
      fc.property(arbSettingsChange, ({ state, settings }) => {
        runs.next();
        deepFreeze(state);
        // The change is not blocked by the reduction rule (8.5).
        expect(checkBillingPeriodReduction(state.data, settings.billingPeriodDays)).toBeNull();
        const next = appReducer(state, { type: 'settingsSaved', settings });
        expect(next.data.settings).toEqual(settings);
        expect(next.data.appliances).toEqual(state.data.appliances);
        expect(next.data.scenarios).toEqual(state.data.scenarios);
        expect(next.working).toEqual(state.working);
        expect(next.data.isDemoData).toBe(state.data.isDemoData);
        expect(next.dataOrigin).toBe('local');
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs.value).toBeGreaterThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 17
// ---------------------------------------------------------------------------------------------

/**
 * Design §6.4. The service computes this before it dispatches `settingsSaved`; the reducer only
 * stores what it is given (design §6.1). The formula is repeated here as the specification.
 */
function nextIsExampleTariff(stored: ElectricitySettings, parsedTariff: number): boolean {
  return stored.isExampleTariff && parsedTariff === stored.tariffPerKwh;
}

const arbTariffTransition = fc
  .record({
    state: arbAppState,
    stored: arbSettings,
    sameTariff: fc.boolean(),
    otherTariff: arbTariff,
    billingPeriodDays: arbBillingPeriodDays,
    otherBillingPeriodDays: arbBillingPeriodDays,
  })
  .map(({ sameTariff, otherTariff, stored, ...rest }) => ({
    ...rest,
    stored,
    parsedTariff: sameTariff ? stored.tariffPerKwh : otherTariff,
  }));

describe('Property 17: Example-tariff flag transitions', () => {
  // Feature: plugwise, Property 17: Example-tariff flag transitions
  // **Validates: Requirements 7.7, 7.12, 7.13**
  it('stores the precomputed flag, and confirming sets only the flag to false', () => {
    const runs = counter();
    fc.assert(
      fc.property(arbTariffTransition, (input) => {
        runs.next();
        const { stored, parsedTariff, billingPeriodDays, otherBillingPeriodDays } = input;
        const state: AppState = deepFreeze({
          ...input.state,
          data: { ...input.state.data, settings: stored },
        });
        const flag = nextIsExampleTariff(stored, parsedTariff);
        // The flag does not depend on the billing period (7.12): both periods store the same flag.
        for (const days of [billingPeriodDays, otherBillingPeriodDays]) {
          const saved: ElectricitySettings = {
            tariffPerKwh: parsedTariff,
            currency: 'IDR',
            billingPeriodDays: days,
            isExampleTariff: flag,
          };
          const next = appReducer(state, { type: 'settingsSaved', settings: saved });
          expect(next.data.settings).toEqual(saved);
          expect(next.data.settings.isExampleTariff).toBe(flag);
          if (parsedTariff !== stored.tariffPerKwh) {
            expect(next.data.settings.isExampleTariff).toBe(false);
          } else {
            expect(next.data.settings.isExampleTariff).toBe(stored.isExampleTariff);
          }
        }
        const confirmed = appReducer(state, { type: 'exampleTariffConfirmed' });
        expect(confirmed.data.settings).toEqual({ ...stored, isExampleTariff: false });
        expect(confirmed.data.appliances).toBe(state.data.appliances);
        expect(confirmed.data.scenarios).toBe(state.data.scenarios);
        expect(confirmed.data.isDemoData).toBe(state.data.isDemoData);
        expect(confirmed.working).toBe(state.working);
        if (!stored.isExampleTariff) expect(confirmed).toBe(state);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs.value).toBeGreaterThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 33
// ---------------------------------------------------------------------------------------------

type ScenarioEdit = {
  readonly state: AppState;
  readonly index: number;
  readonly name: string;
  readonly overrides: OverrideMap;
};

const arbScenarioEdit: fc.Arbitrary<ScenarioEdit> = arbAppState
  .filter((state) => state.data.scenarios.length > 0)
  .chain((state) =>
    fc.record({
      state: fc.constant(state),
      index: fc.nat(MAX_SCENARIOS),
      name: arbName,
      overrides: arbOverrideMapWithOrphans(state.data.appliances),
    })
  );

/** What `scenarioOverridesSaved` must keep: known Appliances only, no empty override (19.3, 17.12). */
function keptOverrides(overrides: OverrideMap, appliances: readonly Appliance[]): OverrideMap {
  const known = new Set(appliances.map((appliance) => appliance.id));
  return Object.fromEntries(
    Object.entries(overrides).filter(
      ([id, override]) => known.has(id) && Object.keys(override).length > 0
    )
  );
}

describe('Property 33: Scenario edits preserve metadata', () => {
  // Feature: plugwise, Property 33: Scenario edits preserve metadata
  // **Validates: Requirements 17.3, 17.4, 17.6**
  it('changes only the edited part of one Scenario, with independent copies', () => {
    const runs = counter();
    fc.assert(
      fc.property(arbScenarioEdit, ({ state, index, name, overrides }) => {
        runs.next();
        deepFreeze(state);
        deepFreeze(overrides);
        const position = index % state.data.scenarios.length;
        const target = state.data.scenarios[position] as Scenario;
        const others = state.data.scenarios.filter((_, at) => at !== position);
        const expectBaselineAndOthers = (next: AppState, keepsTarget: boolean): void => {
          expect(next.data.appliances).toBe(state.data.appliances);
          expect(next.data.settings).toBe(state.data.settings);
          expect(next.data.isDemoData).toBe(state.data.isDemoData);
          expect(next.dataOrigin).toBe('local');
          const rest = next.data.scenarios.filter((scenario) => scenario.id !== target.id);
          expect(rest).toEqual(others);
          expect(next.data.scenarios.some((scenario) => scenario.id === target.id)).toBe(
            keepsTarget
          );
        };

        const renamed = appReducer(state, { type: 'scenarioRenamed', id: target.id, name });
        expectBaselineAndOthers(renamed, true);
        expect(renamed.data.scenarios[position]).toEqual({ ...target, name });

        const saved = appReducer(state, {
          type: 'scenarioOverridesSaved',
          id: target.id,
          overrides,
        });
        expectBaselineAndOthers(saved, true);
        const savedScenario = saved.data.scenarios[position] as Scenario;
        expect(savedScenario).toEqual({
          ...target,
          applianceOverrides: keptOverrides(overrides, state.data.appliances),
        });
        expect(savedScenario.id).toBe(target.id);
        expect(savedScenario.name).toBe(target.name);
        expect(savedScenario.description).toBe(target.description);
        expect(savedScenario.createdAt).toBe(target.createdAt);
        // No shared reference with the input map or its entries (independent copy, 15.8).
        expect(savedScenario.applianceOverrides).not.toBe(overrides);
        for (const [id, override] of Object.entries(savedScenario.applianceOverrides)) {
          expect(override).not.toBe(overrides[id]);
        }

        const deleted = appReducer(state, { type: 'scenarioDeleted', id: target.id });
        expectBaselineAndOthers(deleted, false);
        expect(deleted.data.scenarios).toHaveLength(state.data.scenarios.length - 1);
        expect(deleted.working).toBe(state.working);
      }),
      { numRuns: PROPERTY_NUM_RUNS }
    );
    expect(runs.value).toBeGreaterThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------------------------

describe('limits (design §6.1 defensive invariants)', () => {
  const full = Array.from({ length: MAX_APPLIANCES }, (_, index) => makeAppliance(`a${index}`));
  const almostFull = full.slice(0, MAX_APPLIANCES - 1);

  it('refuses the 201st Appliance for add and duplicate, returning the same state', () => {
    const state = stateWithLists(full, []);
    expect(appReducer(state, { type: 'applianceAdded', appliance: makeAppliance('extra') })).toBe(
      state
    );
    expect(
      appReducer(state, {
        type: 'applianceDuplicated',
        sourceId: 'a0',
        copy: makeAppliance('extra'),
      })
    ).toBe(state);
  });

  it('accepts the 200th Appliance', () => {
    const state = stateWithLists(almostFull, []);
    const added = appReducer(state, { type: 'applianceAdded', appliance: makeAppliance('last') });
    expect(added.data.appliances).toHaveLength(MAX_APPLIANCES);
    const duplicated = appReducer(state, {
      type: 'applianceDuplicated',
      sourceId: 'a0',
      copy: makeAppliance('last'),
    });
    expect(duplicated.data.appliances).toHaveLength(MAX_APPLIANCES);
    expect(duplicated.data.appliances[1]?.id).toBe('last');
  });

  it('refuses the 51st Scenario and accepts the 50th', () => {
    const scenarios = Array.from({ length: MAX_SCENARIOS }, (_, index) =>
      makeScenario(`s${index}`)
    );
    const state = stateWithLists([baseAppliance], scenarios);
    expect(appReducer(state, { type: 'scenarioCreated', scenario: makeScenario('extra') })).toBe(
      state
    );
    const almostFull = stateWithLists([baseAppliance], scenarios.slice(0, MAX_SCENARIOS - 1));
    const created = appReducer(almostFull, {
      type: 'scenarioCreated',
      scenario: makeScenario('last'),
    });
    expect(created.data.scenarios).toHaveLength(MAX_SCENARIOS);
    expect(created.data.scenarios[MAX_SCENARIOS - 1]?.id).toBe('last');
  });
});

describe('actions that name an unknown id', () => {
  const state = richState();
  const unknownActions: readonly AppAction[] = [
    { type: 'applianceUpdated', appliance: makeAppliance('nope') },
    { type: 'applianceDuplicated', sourceId: 'nope', copy: makeAppliance('copy') },
    { type: 'applianceDeleted', id: 'nope' },
    { type: 'scenarioRenamed', id: 'nope', name: 'x' },
    { type: 'scenarioOverridesSaved', id: 'nope', overrides: {} },
    { type: 'scenarioDeleted', id: 'nope' },
    {
      type: 'workingOverrideSet',
      applianceId: 'nope',
      field: 'hoursPerDay',
      value: 2,
      baselineValue: 8,
    },
    {
      type: 'workingInputInvalid',
      applianceId: 'nope',
      field: 'hoursPerDay',
      raw: 'x',
      message: 'bad',
    },
    { type: 'workingExclusionSet', applianceId: 'nope', isExcluded: true },
    { type: 'workingLoaded', sourceScenarioId: 'nope', overrides: {} },
    { type: 'workingLinked', sourceScenarioId: 'nope' },
  ];

  it.each(unknownActions.map((action) => [action.type, action] as const))(
    '%s returns the same state',
    (_type, action) => {
      expect(appReducer(state, action)).toBe(state);
    }
  );

  it('ignores an action type it does not know', () => {
    const unknown = { type: 'somethingElse' } as unknown as AppAction;
    expect(appReducer(state, unknown)).toBe(state);
  });
});

describe('reference preservation', () => {
  it('keeps untouched slices after an Appliance action', () => {
    const state = richState();
    const next = appReducer(state, { type: 'applianceAdded', appliance: makeAppliance('new') });
    expect(next.data.settings).toBe(state.data.settings);
    expect(next.data.scenarios).toBe(state.data.scenarios);
    expect(next.working).toBe(state.working);
  });

  it('keeps Scenarios and the Working_Scenario that do not mention a deleted id', () => {
    const state = richState();
    const next = appReducer(state, { type: 'applianceDeleted', id: 'demo-led-lamp' });
    expect(next.data.scenarios).toBe(state.data.scenarios);
    expect(next.working).toBe(state.working);
  });

  it('keeps Scenarios that do not mention a deleted id when others do', () => {
    const state = richState();
    const next = appReducer(state, { type: 'applianceDeleted', id: 'demo-laptop' });
    expect(next.data.scenarios[1]).toBe(state.data.scenarios[1]);
    expect(next.data.scenarios[0]?.applianceOverrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
  });

  it('keeps the state when the example tariff is already confirmed', () => {
    const state = createInitialState({
      ...DEMO_DATA,
      settings: { ...DEMO_DATA.settings, isExampleTariff: false },
    });
    expect(appReducer(state, { type: 'exampleTariffConfirmed' })).toBe(state);
  });

  it('keeps the state when clearing an already empty Working_Scenario of a local state', () => {
    const state: AppState = { ...createInitialState(DEMO_DATA), dataOrigin: 'local' };
    expect(appReducer(state, { type: 'workingCleared' })).toBe(state);
  });
});

describe('delete cascade', () => {
  it('keeps a Scenario that the deletion leaves without overrides', () => {
    const state = stateWithLists(
      [makeAppliance('a'), makeAppliance('b')],
      [makeScenario('only-a', { a: { quantity: 2 } })]
    );
    const next = appReducer(state, { type: 'applianceDeleted', id: 'a' });
    expect(next.data.scenarios).toEqual([makeScenario('only-a', {})]);
  });

  it('removes the invalid-input and override entries of the Working_Scenario', () => {
    const next = appReducer(richState(), { type: 'applianceDeleted', id: 'demo-laptop' });
    expect(next.working.overrides).toEqual({ 'demo-ac': { quantity: 2 } });
    expect(next.working.invalidInputs).toEqual({});
    expect(next.working.sourceScenarioId).toBe('s1');
  });
});

describe('dataReplaced and dataOrigin', () => {
  it.each(['local', 'external'] as const)('replaces data with origin %s', (origin) => {
    const state = richState();
    const data: PersistedData = { ...DEMO_DATA, isDemoData: false, appliances: [] };
    const next = appReducer(state, { type: 'dataReplaced', data, origin });
    expect(next.data).toBe(data);
    expect(next.dataOrigin).toBe(origin);
    expect(next.dataGeneration).toBe(state.dataGeneration + 1);
    expect(next.working).toBe(EMPTY_WORKING);
    expect(next.persistence).toBe(state.persistence);
  });

  it('sets dataOrigin to local after every action that changes the state', () => {
    const changing: readonly AppAction[] = [
      { type: 'applianceAdded', appliance: makeAppliance('new') },
      { type: 'applianceUpdated', appliance: makeAppliance('demo-ac', { name: 'Renamed' }) },
      { type: 'applianceDuplicated', sourceId: 'demo-ac', copy: makeAppliance('dup') },
      { type: 'applianceDeleted', id: 'demo-ac' },
      { type: 'settingsSaved', settings: { ...DEMO_DATA.settings, tariffPerKwh: 1 } },
      { type: 'exampleTariffConfirmed' },
      { type: 'scenarioCreated', scenario: makeScenario('s3') },
      { type: 'scenarioRenamed', id: 's1', name: 'New name' },
      { type: 'scenarioOverridesSaved', id: 's1', overrides: {} },
      { type: 'scenarioDeleted', id: 's1' },
      {
        type: 'workingOverrideSet',
        applianceId: 'demo-ac',
        field: 'hoursPerDay',
        value: 2,
        baselineValue: 8,
      },
      {
        type: 'workingInputInvalid',
        applianceId: 'demo-ac',
        field: 'hoursPerDay',
        raw: 'x',
        message: 'bad',
      },
      { type: 'workingExclusionSet', applianceId: 'demo-ac', isExcluded: true },
      { type: 'workingReset' },
      { type: 'workingLoaded', sourceScenarioId: 's2', overrides: {} },
      { type: 'workingLinked', sourceScenarioId: 's2' },
      { type: 'workingCleared' },
    ];
    for (const action of changing) {
      const state = richState();
      const next = appReducer(state, action);
      expect(next, action.type).not.toBe(state);
      expect(next.dataOrigin, action.type).toBe('local');
      expect(next.persistence, action.type).toBe('normal');
    }
  });
});

describe('Working_Scenario actions', () => {
  it('workingReset clears overrides and invalid inputs, bumps the counter and keeps the link', () => {
    const next = appReducer(richState(), { type: 'workingReset' });
    expect(next.working).toEqual({
      sourceScenarioId: 's1',
      overrides: {},
      invalidInputs: {},
      resetCounter: 3,
    });
  });

  it('workingLoaded copies overrides without orphans or empty entries, and clears invalid inputs', () => {
    const source = {
      'demo-ac': { hoursPerDay: 3 },
      ghost: { quantity: 4 },
      'demo-laptop': {},
    };
    const next = appReducer(richState(), {
      type: 'workingLoaded',
      sourceScenarioId: 's2',
      overrides: source,
    });
    expect(next.working.overrides).toEqual({ 'demo-ac': { hoursPerDay: 3 } });
    expect(next.working.sourceScenarioId).toBe('s2');
    expect(next.working.invalidInputs).toEqual({});
    expect(next.working.resetCounter).toBe(3);
    // Mutating the source afterwards does not reach the stored copy.
    source['demo-ac'].hoursPerDay = 99;
    expect(next.working.overrides['demo-ac']?.hoursPerDay).toBe(3);
  });

  it('workingLinked changes only the link', () => {
    const state = richState();
    const next = appReducer(state, { type: 'workingLinked', sourceScenarioId: 's2' });
    expect(next.working).toEqual({ ...state.working, sourceScenarioId: 's2' });
  });

  it('workingCleared returns the shared empty value', () => {
    expect(appReducer(richState(), { type: 'workingCleared' }).working).toBe(EMPTY_WORKING);
  });

  it('copies saved overrides so later Working_Scenario edits do not reach the Scenario', () => {
    const state = richState();
    const saved = appReducer(state, {
      type: 'scenarioOverridesSaved',
      id: 's2',
      overrides: state.working.overrides,
    });
    const edited = appReducer(saved, {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'quantity',
      value: 5,
      baselineValue: 1,
    });
    expect(edited.data.scenarios[1]?.applianceOverrides).toEqual(state.working.overrides);
    expect(edited.data.scenarios[1]?.applianceOverrides['demo-ac']).not.toBe(
      state.working.overrides['demo-ac']
    );
  });

  it('removes an override when the value equals the Baseline and drops empty overrides', () => {
    const state = richState();
    const next = appReducer(state, {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'quantity',
      value: 1,
      baselineValue: 1,
    });
    expect(next.working.overrides).toEqual({ 'demo-laptop': { isExcluded: true } });
  });

  it('keeps isExcluded when a numeric field is reset to the Baseline', () => {
    const state = stateWithLists(DEMO_DATA.appliances, []);
    const excluded = appReducer(state, {
      type: 'workingExclusionSet',
      applianceId: 'demo-ac',
      isExcluded: true,
    });
    const edited = appReducer(excluded, {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      value: 2,
      baselineValue: 8,
    });
    const reset = appReducer(edited, {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      value: 8,
      baselineValue: 8,
    });
    expect(reset.working.overrides).toEqual({ 'demo-ac': { isExcluded: true } });
    const included = appReducer(reset, {
      type: 'workingExclusionSet',
      applianceId: 'demo-ac',
      isExcluded: false,
    });
    expect(included.working.overrides).toEqual({});
  });
});

describe('immutability', () => {
  const actions: readonly AppAction[] = [
    { type: 'applianceAdded', appliance: makeAppliance('new') },
    { type: 'applianceUpdated', appliance: makeAppliance('demo-ac', { name: 'Renamed' }) },
    { type: 'applianceDuplicated', sourceId: 'demo-ac', copy: makeAppliance('dup') },
    { type: 'applianceDeleted', id: 'demo-ac' },
    { type: 'applianceDeleted', id: 'demo-laptop' },
    { type: 'settingsSaved', settings: { ...DEMO_DATA.settings, tariffPerKwh: 1 } },
    { type: 'exampleTariffConfirmed' },
    { type: 'scenarioCreated', scenario: makeScenario('s3') },
    { type: 'scenarioRenamed', id: 's1', name: 'New name' },
    {
      type: 'scenarioOverridesSaved',
      id: 's1',
      overrides: { 'demo-ac': { quantity: 2 }, ghost: { quantity: 1 } },
    },
    { type: 'scenarioDeleted', id: 's1' },
    {
      type: 'dataReplaced',
      data: { ...DEMO_DATA, scenarios: [makeScenario('x')] },
      origin: 'external',
    },
    {
      type: 'workingOverrideSet',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      value: 2,
      baselineValue: 8,
    },
    {
      type: 'workingInputInvalid',
      applianceId: 'demo-ac',
      field: 'hoursPerDay',
      raw: 'x',
      message: 'bad',
    },
    {
      type: 'workingInputInvalid',
      applianceId: 'demo-laptop',
      field: 'hoursPerDay',
      raw: 'y',
      message: 'bad',
    },
    {
      type: 'workingOverrideSet',
      applianceId: 'demo-laptop',
      field: 'hoursPerDay',
      value: 2,
      baselineValue: 8,
    },
    { type: 'workingExclusionSet', applianceId: 'demo-laptop', isExcluded: false },
    { type: 'workingReset' },
    { type: 'workingLoaded', sourceScenarioId: 's2', overrides: { 'demo-ac': { quantity: 2 } } },
    { type: 'workingLinked', sourceScenarioId: 's2' },
    { type: 'workingCleared' },
  ];

  it.each(actions.map((action, index) => [`${index} ${action.type}`, action] as const))(
    '%s never mutates its inputs',
    (_label, action) => {
      const state = deepFreeze(richState());
      const frozenAction = deepFreeze(structuredClone(action));
      const snapshot = structuredClone(state);
      const actionSnapshot = structuredClone(frozenAction);
      // A frozen state makes any in-place write throw in strict mode.
      expect(() => appReducer(state, frozenAction)).not.toThrow();
      expect(state).toEqual(snapshot);
      expect(frozenAction).toEqual(actionSnapshot);
    }
  );
});
