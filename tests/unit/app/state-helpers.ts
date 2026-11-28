/**
 * Shared helpers of the application-state tests (Task 16.2; design §3.8, §6.1, §13.3).
 *
 * Not a test file: it only holds generators and small utilities used by `app-reducer.test.ts`,
 * `simulator-model.test.ts` and `simulator-view.test.ts`.
 */
import * as fc from 'fast-check';
import type { AppState } from '@/app/state/app-state';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import type {
  InvalidOverrideInput,
  OverridableNumericField,
  OverrideMap,
  WorkingScenario,
} from '@/domain/models/scenario';
import { arbOverrideMap, arbPersistedData } from '../../support/arbitraries';

export const NUMERIC_FIELDS: readonly OverridableNumericField[] = [
  'hoursPerDay',
  'daysPerPeriod',
  'quantity',
];

/** Freezes a value and everything reachable from it, so any mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** A state with the given data and an empty Working_Scenario. */
export function stateOf(data: PersistedData, working?: Partial<WorkingScenario>): AppState {
  return {
    data,
    dataOrigin: 'startup',
    dataGeneration: 0,
    working: {
      sourceScenarioId: null,
      overrides: {},
      invalidInputs: {},
      resetCounter: 0,
      ...working,
    },
    persistence: 'normal',
  };
}

/** The same record without one key (own data properties only). */
export function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([entryKey]) => entryKey !== key));
}

const arbInvalidEntry: fc.Arbitrary<InvalidOverrideInput> = fc.record({
  raw: fc.string({ maxLength: 20 }),
  message: fc.string({ minLength: 1, maxLength: 40 }),
});

const arbInvalidFields: fc.Arbitrary<
  Partial<Record<OverridableNumericField, InvalidOverrideInput>>
> = fc
  .record(
    {
      hoursPerDay: arbInvalidEntry,
      daysPerPeriod: arbInvalidEntry,
      quantity: arbInvalidEntry,
    },
    { requiredKeys: [] }
  )
  .filter((fields) => Object.keys(fields).length > 0);

function arbInvalidInputs(
  appliances: readonly Appliance[]
): fc.Arbitrary<WorkingScenario['invalidInputs']> {
  if (appliances.length === 0) return fc.constant({});
  const ids = appliances.map((appliance) => appliance.id);
  return fc.oneof(
    { weight: 2, arbitrary: fc.constant({}) },
    {
      weight: 3,
      arbitrary: fc
        .uniqueArray(fc.tuple(fc.constantFrom(...ids), arbInvalidFields), {
          selector: ([id]) => id,
          minLength: 1,
          maxLength: Math.min(4, ids.length),
        })
        .map((entries) => Object.fromEntries(entries)),
    }
  );
}

function arbWorking(data: PersistedData): fc.Arbitrary<WorkingScenario> {
  const sourceIds = data.scenarios.map((scenario) => scenario.id);
  const arbSource: fc.Arbitrary<string | null> =
    sourceIds.length === 0
      ? fc.constant(null)
      : fc.oneof(fc.constant(null), fc.constantFrom(...sourceIds));
  const overrides: fc.Arbitrary<OverrideMap> = arbOverrideMap(
    data.appliances,
    data.settings.billingPeriodDays
  );
  return fc.record({
    sourceScenarioId: arbSource,
    overrides,
    invalidInputs: arbInvalidInputs(data.appliances),
    resetCounter: fc.nat(1000),
  });
}

/** Any application state: random data, Working_Scenario, origin, generation and session mode. */
export const arbAppState: fc.Arbitrary<AppState> = arbPersistedData.chain((data) =>
  fc
    .record({
      working: arbWorking(data),
      dataOrigin: fc.constantFrom('startup', 'local', 'external'),
      dataGeneration: fc.nat(1000),
      persistence: fc.constantFrom('normal', 'sessionLocked'),
    })
    .map((rest) => ({ data, ...rest }))
);

/** `arbAppState` with at least one Appliance. */
export const arbAppStateWithAppliances: fc.Arbitrary<AppState> = arbAppState.filter(
  (state) => state.data.appliances.length > 0
);
