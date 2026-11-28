/**
 * Example tests of the billing-period reduction check (Task 11.4, requirement 8.5, assumption A-2,
 * design §6.4). Property 18 (exactness over generated data) is in `summary.test.ts`, where
 * Task 11.4 places it.
 *
 * 8.5: a new `billingPeriodDays` is rejected when it is lower than the `daysPerPeriod` of any
 * stored Appliance or of any Override that sets `daysPerPeriod` in a saved Scenario, and the
 * message names each affected Appliance and each affected Scenario.
 */
import { describe, expect, it } from 'vitest';
import { checkBillingPeriodReduction } from '@/domain/calculations';
import type { Appliance } from '@/domain/models/appliance';
import { MAX_APPLIANCES, MAX_BILLING_PERIOD_DAYS, MAX_SCENARIOS } from '@/domain/models/limits';
import type { ApplianceOverride, Scenario } from '@/domain/models/scenario';

function appliance(id: string, daysPerPeriod: number, name = `Appliance ${id}`): Appliance {
  return {
    id,
    name,
    category: 'Other',
    powerWatts: 100,
    hoursPerDay: 1,
    daysPerPeriod,
    quantity: 1,
  };
}

function scenario(
  id: string,
  applianceOverrides: Readonly<Record<string, ApplianceOverride>>,
  name = `Scenario ${id}`
): Scenario {
  return {
    id,
    name,
    description: '',
    applianceOverrides,
    createdAt: '2025-01-01T00:00:00.000Z',
  };
}

describe('checkBillingPeriodReduction: no conflict (8.5)', () => {
  it('returns null for empty data', () => {
    expect(checkBillingPeriodReduction({ appliances: [], scenarios: [] }, 1)).toBeNull();
  });

  it('returns null for the maximum billing period of 366 days', () => {
    const data = {
      appliances: [appliance('a', 366)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 366 } })],
    };
    expect(checkBillingPeriodReduction(data, MAX_BILLING_PERIOD_DAYS)).toBeNull();
  });

  it('allows a new period that equals a `daysPerPeriod` (only a lower period conflicts)', () => {
    const data = {
      appliances: [appliance('a', 30), appliance('b', 12)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 30 }, b: { daysPerPeriod: 20 } })],
    };
    expect(checkBillingPeriodReduction(data, 30)).toBeNull();
  });

  it('returns null at a period of 1 when every `daysPerPeriod` is 1', () => {
    const data = {
      appliances: [appliance('a', 1)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 1 } })],
    };
    expect(checkBillingPeriodReduction(data, 1)).toBeNull();
  });

  it('ignores Overrides that do not set `daysPerPeriod`', () => {
    const data = {
      appliances: [appliance('a', 10)],
      scenarios: [scenario('s', { a: { hoursPerDay: 24, quantity: 100, isExcluded: true } })],
    };
    expect(checkBillingPeriodReduction(data, 10)).toBeNull();
  });

  it('ignores a Scenario without Overrides', () => {
    expect(
      checkBillingPeriodReduction(
        { appliances: [appliance('a', 5)], scenarios: [scenario('s', {})] },
        5
      )
    ).toBeNull();
  });

  it('ignores an Override keyed by an id that is not an Appliance (orphan)', () => {
    // Design §7.8 guarantees no orphans in valid data, and 3.3 removes them with the Appliance;
    // the check therefore only looks at the ids of the stored Appliances.
    const data = {
      appliances: [appliance('a', 10)],
      scenarios: [scenario('s', { gone: { daysPerPeriod: 366 }, a: { daysPerPeriod: 10 } })],
    };
    expect(checkBillingPeriodReduction(data, 10)).toBeNull();
  });

  it('does not read inherited object properties as Overrides', () => {
    // An Appliance id that equals a prototype member must not pick up `Object.prototype` values.
    const data = {
      appliances: [appliance('toString', 5), appliance('constructor', 5)],
      scenarios: [scenario('s', {})],
    };
    expect(checkBillingPeriodReduction(data, 5)).toBeNull();
  });
});

describe('checkBillingPeriodReduction: conflicts (8.5)', () => {
  it('lists each conflicting Appliance with id, name and `daysPerPeriod`, in list order', () => {
    const data = {
      appliances: [
        appliance('c', 31, 'Cooker'),
        appliance('a', 10, 'Lamp'),
        appliance('b', 40, 'AC'),
      ],
      scenarios: [],
    };
    expect(checkBillingPeriodReduction(data, 30)).toStrictEqual({
      appliances: [
        { id: 'c', name: 'Cooker', daysPerPeriod: 31 },
        { id: 'b', name: 'AC', daysPerPeriod: 40 },
      ],
      scenarios: [],
    });
  });

  it('returns only id, name and `daysPerPeriod` of an Appliance, not other fields', () => {
    const conflict = checkBillingPeriodReduction(
      { appliances: [{ ...appliance('a', 20), description: 'x' }], scenarios: [] },
      19
    );
    expect(conflict?.appliances[0]).toStrictEqual({
      id: 'a',
      name: 'Appliance a',
      daysPerPeriod: 20,
    });
  });

  it('lists a Scenario whose Override sets `daysPerPeriod` above the new period', () => {
    const data = {
      appliances: [appliance('a', 5)],
      scenarios: [scenario('s1', { a: { daysPerPeriod: 28 } }, 'Summer')],
    };
    expect(checkBillingPeriodReduction(data, 27)).toStrictEqual({
      appliances: [],
      scenarios: [{ id: 's1', name: 'Summer', applianceIds: ['a'] }],
    });
  });

  it('lists the Appliance ids of a Scenario in Appliance list order, not Override key order', () => {
    const data = {
      appliances: [appliance('z', 1), appliance('m', 1), appliance('a', 1), appliance('2', 1)],
      scenarios: [
        scenario('s', {
          a: { daysPerPeriod: 20 },
          m: { daysPerPeriod: 21 },
          z: { daysPerPeriod: 22 },
          '2': { daysPerPeriod: 23 },
        }),
      ],
    };
    expect(checkBillingPeriodReduction(data, 10)?.scenarios).toStrictEqual([
      { id: 's', name: 'Scenario s', applianceIds: ['z', 'm', 'a', '2'] },
    ]);
  });

  it('keeps Scenario storage order and skips Scenarios without a conflicting Override', () => {
    const data = {
      appliances: [appliance('a', 1), appliance('b', 1)],
      scenarios: [
        scenario('s3', { a: { daysPerPeriod: 15 } }),
        scenario('s1', { b: { daysPerPeriod: 10 } }),
        scenario('s2', { a: { daysPerPeriod: 11 }, b: { daysPerPeriod: 16 } }),
      ],
    };
    expect(checkBillingPeriodReduction(data, 10)?.scenarios).toStrictEqual([
      { id: 's3', name: 'Scenario s3', applianceIds: ['a'] },
      { id: 's2', name: 'Scenario s2', applianceIds: ['a', 'b'] },
    ]);
  });

  it('lists only the Overrides above the period, not those that equal it or fall below', () => {
    const data = {
      appliances: [appliance('a', 1), appliance('b', 1), appliance('c', 1)],
      scenarios: [
        scenario('s', {
          a: { daysPerPeriod: 9 },
          b: { daysPerPeriod: 10 },
          c: { daysPerPeriod: 11 },
        }),
      ],
    };
    expect(checkBillingPeriodReduction(data, 10)?.scenarios).toStrictEqual([
      { id: 's', name: 'Scenario s', applianceIds: ['c'] },
    ]);
  });

  it('reports Appliances and Scenarios together', () => {
    const data = {
      appliances: [appliance('a', 30)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 25 } })],
    };
    expect(checkBillingPeriodReduction(data, 20)).toStrictEqual({
      appliances: [{ id: 'a', name: 'Appliance a', daysPerPeriod: 30 }],
      scenarios: [{ id: 's', name: 'Scenario s', applianceIds: ['a'] }],
    });
  });

  it('reports a Scenario even when no stored Appliance conflicts', () => {
    const data = {
      appliances: [appliance('a', 5)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 15, isExcluded: true } })],
    };
    expect(checkBillingPeriodReduction(data, 14)).toStrictEqual({
      appliances: [],
      scenarios: [{ id: 's', name: 'Scenario s', applianceIds: ['a'] }],
    });
  });

  it('still lists an excluded Override that sets `daysPerPeriod` (8.5 looks at the field only)', () => {
    const data = {
      appliances: [appliance('a', 5)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 40, isExcluded: true } })],
    };
    expect(checkBillingPeriodReduction(data, 39)?.scenarios).toHaveLength(1);
  });

  it('ignores an orphan Override even when it is above the period, but lists the real ones', () => {
    const data = {
      appliances: [appliance('a', 1)],
      scenarios: [scenario('s', { gone: { daysPerPeriod: 366 }, a: { daysPerPeriod: 50 } })],
    };
    expect(checkBillingPeriodReduction(data, 49)?.scenarios).toStrictEqual([
      { id: 's', name: 'Scenario s', applianceIds: ['a'] },
    ]);
  });

  it('does not list a Scenario whose only high Override is an orphan', () => {
    const data = {
      appliances: [appliance('a', 1)],
      scenarios: [scenario('s', { gone: { daysPerPeriod: 366 } })],
    };
    expect(checkBillingPeriodReduction(data, 1)).toBeNull();
  });

  it('treats the new period of 1 as a conflict for every `daysPerPeriod` above 1', () => {
    const data = {
      appliances: [appliance('a', 1), appliance('b', 2)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 2 } })],
    };
    expect(checkBillingPeriodReduction(data, 1)).toStrictEqual({
      appliances: [{ id: 'b', name: 'Appliance b', daysPerPeriod: 2 }],
      scenarios: [{ id: 's', name: 'Scenario s', applianceIds: ['a'] }],
    });
  });

  it('handles 200 Appliances and 50 Scenarios and keeps the order of both lists', () => {
    const appliances = Array.from({ length: MAX_APPLIANCES }, (_, index) =>
      appliance(`app-${index}`, (index % 60) + 1)
    );
    const scenarios = Array.from({ length: MAX_SCENARIOS }, (_, index) =>
      scenario(
        `sc-${index}`,
        index % 2 === 0
          ? {
              [`app-${index}`]: { daysPerPeriod: 61 },
              [`app-${index + 100}`]: { daysPerPeriod: 40 },
            }
          : { [`app-${index}`]: { daysPerPeriod: 5 } }
      )
    );
    const conflict = checkBillingPeriodReduction({ appliances, scenarios }, 45);
    expect(conflict?.appliances.map((entry) => entry.id)).toStrictEqual(
      appliances.filter((entry) => entry.daysPerPeriod > 45).map((entry) => entry.id)
    );
    // `daysPerPeriod` cycles 1…60 over the list: 15 values above 45 per full cycle, three full cycles.
    expect(conflict?.appliances).toHaveLength(45);
    expect(conflict?.scenarios.map((entry) => entry.id)).toStrictEqual(
      scenarios.filter((_, index) => index % 2 === 0).map((entry) => entry.id)
    );
    expect(conflict?.scenarios[0]?.applianceIds).toStrictEqual(['app-0']);
  });
});

describe('checkBillingPeriodReduction: input safety', () => {
  it('does not modify its input', () => {
    const data = {
      appliances: [appliance('a', 30), appliance('b', 3)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 28 }, b: { hoursPerDay: 2 } })],
    };
    const before = JSON.stringify(data);
    checkBillingPeriodReduction(data, 5);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('accepts deeply frozen input', () => {
    const frozenAppliance = Object.freeze(appliance('a', 30));
    const frozenOverride = Object.freeze({ daysPerPeriod: 29 });
    const frozenScenario = Object.freeze(scenario('s', Object.freeze({ a: frozenOverride })));
    const data = Object.freeze({
      appliances: Object.freeze([frozenAppliance]),
      scenarios: Object.freeze([frozenScenario]),
    });
    expect(checkBillingPeriodReduction(data, 10)).not.toBeNull();
  });

  it('is deterministic', () => {
    const data = {
      appliances: [appliance('a', 30)],
      scenarios: [scenario('s', { a: { daysPerPeriod: 28 } })],
    };
    expect(checkBillingPeriodReduction(data, 10)).toStrictEqual(
      checkBillingPeriodReduction(data, 10)
    );
  });
});
