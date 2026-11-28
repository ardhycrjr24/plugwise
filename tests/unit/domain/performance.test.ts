/**
 * Performance of the Comparison_Calculator on a maximum-size Practical_Dataset (Task 13.3;
 * requirement 31.1, Assumption A-40; design §5.4: the Baseline energies are computed once and
 * reused for every Scenario).
 *
 * Protocol of 31.1: one invocation of `compareScenarios` over 200 Appliances and 50 Scenarios, each
 * Scenario holding an Override for every one of the 200 Appliances; 1 unmeasured warm-up run, then
 * 10 consecutive timed runs in the Vitest Node environment; the median must stay under 50 ms. The
 * threshold is the working default of A-40 and is not loosened here.
 *
 * The dataset is built from fixed formulas (no randomness), so every run and every machine times
 * the same work.
 */
import { describe, expect, it } from 'vitest';
import { compareScenario, compareScenarios } from '@/domain/calculations';
import { APPLIANCE_CATEGORIES, type Appliance } from '@/domain/models/appliance';
import { MAX_APPLIANCES, MAX_SCENARIOS } from '@/domain/models/limits';
import type { ApplianceOverride, OverrideMap, Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';

/** 31.1: the median of the timed runs must be below this many milliseconds. */
const BUDGET_MS = 50;
const WARM_UP_RUNS = 1;
const TIMED_RUNS = 10;
/** Scenarios compared one by one with `compareScenario`: first, middle, last. */
const SAMPLED_SCENARIO_INDEXES = [0, 24, 49] as const;

const SETTINGS: ElectricitySettings = {
  tariffPerKwh: 1500,
  currency: 'IDR',
  billingPeriodDays: 30,
  isExampleTariff: false,
};

function buildAppliance(index: number): Appliance {
  return {
    id: `appliance-${index}`,
    name: `Appliance ${index}`,
    category: APPLIANCE_CATEGORIES[index % APPLIANCE_CATEGORIES.length] ?? 'Other',
    powerWatts: 50 + ((index * 37) % 1950) + (index % 4) * 0.25,
    hoursPerDay: 0.5 + (index % 48) * 0.5,
    daysPerPeriod: 1 + (index % SETTINGS.billingPeriodDays),
    quantity: 1 + (index % 5),
  };
}

/** One Override per Appliance; the shape rotates through the four overridable fields. */
function buildOverride(applianceIndex: number, scenarioIndex: number): ApplianceOverride {
  const hoursPerDay = 0.25 + ((applianceIndex * 7 + scenarioIndex * 3) % 95) * 0.25;
  const daysPerPeriod = 1 + ((applianceIndex + scenarioIndex * 5) % SETTINGS.billingPeriodDays);
  const quantity = 1 + ((applianceIndex * 3 + scenarioIndex) % 100);
  const isExcluded = (applianceIndex + scenarioIndex) % 2 === 0;
  switch ((applianceIndex + scenarioIndex) % 5) {
    case 0:
      return { hoursPerDay };
    case 1:
      return { daysPerPeriod };
    case 2:
      return { quantity };
    case 3:
      return { isExcluded };
    default:
      return { hoursPerDay, daysPerPeriod, quantity, isExcluded };
  }
}

function buildScenario(scenarioIndex: number, appliances: readonly Appliance[]): Scenario {
  const overrideEntries = appliances.map(
    (appliance, applianceIndex) =>
      [appliance.id, buildOverride(applianceIndex, scenarioIndex)] as const
  );
  const applianceOverrides: OverrideMap = Object.fromEntries(overrideEntries);
  return {
    id: `scenario-${scenarioIndex}`,
    name: `Scenario ${scenarioIndex}`,
    description: '',
    applianceOverrides,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function buildDataset(): { appliances: Appliance[]; scenarios: Scenario[] } {
  const appliances = Array.from({ length: MAX_APPLIANCES }, (_unused, index) =>
    buildAppliance(index)
  );
  const scenarios = Array.from({ length: MAX_SCENARIOS }, (_unused, index) =>
    buildScenario(index, appliances)
  );
  return { appliances, scenarios };
}

/** Median of an even-sized sample: mean of the two middle values. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const upper = sorted.length / 2;
  return ((sorted[upper - 1] ?? 0) + (sorted[upper] ?? 0)) / 2;
}

/** Freezes `root` and everything reachable through arrays and own properties of objects. */
function deepFreeze<T>(root: T): T {
  const pending: unknown[] = [root];
  while (pending.length > 0) {
    const item = pending.pop();
    if (typeof item === 'object' && item !== null && !Object.isFrozen(item)) {
      Object.freeze(item);
      pending.push(...Object.values(item));
    }
  }
  return root;
}

describe('Comparison_Calculator performance (31.1, A-40)', () => {
  const { appliances, scenarios } = buildDataset();

  it('builds the maximum-size dataset: 200 Appliances, 50 Scenarios, 200 Overrides each', () => {
    expect(appliances).toHaveLength(200);
    expect(new Set(appliances.map((appliance) => appliance.id)).size).toBe(200);
    expect(scenarios).toHaveLength(50);
    for (const scenario of scenarios) {
      expect(Object.keys(scenario.applianceOverrides)).toHaveLength(200);
    }
    const shapes = new Set(
      scenarios.flatMap((scenario) =>
        Object.values(scenario.applianceOverrides).map((override) =>
          Object.keys(override).join('+')
        )
      )
    );
    expect([...shapes].sort()).toStrictEqual([
      'daysPerPeriod',
      'hoursPerDay',
      'hoursPerDay+daysPerPeriod+quantity+isExcluded',
      'isExcluded',
      'quantity',
    ]);
  });

  it('compares all Scenarios with a median under 50 ms over 10 runs after 1 warm-up run', () => {
    const inputsBefore = structuredClone({ appliances, scenarios, settings: SETTINGS });

    for (let warmUp = 0; warmUp < WARM_UP_RUNS; warmUp += 1) {
      compareScenarios(appliances, scenarios, SETTINGS);
    }

    const durations: number[] = [];
    const outcomes: ReturnType<typeof compareScenarios>[] = [];
    for (let run = 0; run < TIMED_RUNS; run += 1) {
      const start = performance.now();
      const outcome = compareScenarios(appliances, scenarios, SETTINGS);
      durations.push(performance.now() - start);
      outcomes.push(outcome);
    }

    // The work was really done: 50 results, none of them an error or out of range.
    expect(durations).toHaveLength(TIMED_RUNS);
    const [first] = outcomes;
    expect(first?.ok).toBe(true);
    if (first === undefined || !first.ok) {
      throw new Error('compareScenarios did not succeed on the maximum-size dataset');
    }
    expect(Object.keys(first.value.byScenarioId)).toHaveLength(50);
    expect(typeof first.value.baseline.baselineEnergyKwh).toBe('number');
    expect(typeof first.value.baseline.baselineEstimatedCost).toBe('number');
    for (const result of Object.values(first.value.byScenarioId)) {
      for (const value of Object.values(result)) {
        expect(value === null || typeof value === 'number').toBe(true);
      }
    }

    // Determinism over the 10 runs and non-mutation of the large input.
    for (const outcome of outcomes) {
      expect(outcome).toStrictEqual(first);
    }
    expect({ appliances, scenarios, settings: SETTINGS }).toStrictEqual(inputsBefore);

    expect(median(durations)).toBeLessThan(BUDGET_MS);
  });

  it('gives the same results for deep-frozen input as for unfrozen input', () => {
    const frozen = deepFreeze(structuredClone({ appliances, scenarios, settings: SETTINGS }));
    expect(compareScenarios(frozen.appliances, frozen.scenarios, frozen.settings)).toStrictEqual(
      compareScenarios(appliances, scenarios, SETTINGS)
    );
  });

  it.each(SAMPLED_SCENARIO_INDEXES)(
    'gives for scenario %i the same result in the batch as compareScenario alone',
    (scenarioIndex) => {
      const batch = compareScenarios(appliances, scenarios, SETTINGS);
      const scenario = scenarios[scenarioIndex];
      expect(batch.ok).toBe(true);
      expect(scenario).toBeDefined();
      if (!batch.ok || scenario === undefined) {
        return;
      }
      const single = compareScenario(appliances, scenario.applianceOverrides, SETTINGS);
      expect(single.ok).toBe(true);
      if (!single.ok) {
        return;
      }
      expect(batch.value.byScenarioId[scenario.id]).toStrictEqual(single.value);
      expect(batch.value.baseline).toStrictEqual({
        baselineEnergyKwh: single.value.baselineEnergyKwh,
        baselineEstimatedCost: single.value.baselineEstimatedCost,
      });
    }
  );
});
