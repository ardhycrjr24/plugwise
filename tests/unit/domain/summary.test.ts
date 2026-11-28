/**
 * Tests of the Baseline summary (Task 11.4, design §3.6, §4.1, §4.4.1; requirements 13.1–13.7,
 * 3.5, 3.6, 29.11 (numbers), 39.2, 39.7; assumptions A-15, A-29; design defaults DP-8, DP-9, DP-24)
 * and Properties 18, 19 and 20.
 *
 * Out of scope here: the formatted strings of 29.11 (Task 12.3), the comparators in isolation
 * (`ordering.test.ts`), the chart data and Property 21 (`chart-data.test.ts`), the billing-period
 * examples (`billing-period.test.ts`; Property 18 lives in this file, as Task 11.4 states) and the
 * OD-01 per-Appliance cost case (`limits.test.ts`, extended here for shares and categories).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildBaselineSummary, checkBillingPeriodReduction } from '@/domain/calculations';
import {
  APPLIANCE_CATEGORIES,
  type Appliance,
  type ApplianceCategory,
} from '@/domain/models/appliance';
import type { BaselineSummary, CalcOutcome, GuardedPercentage } from '@/domain/models/calculation';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { MAX_ENERGY_KWH } from '@/domain/models/limits';
import { validateAppliance } from '@/domain/validation';
import { arbApplianceList, arbPersistedData, arbSettings } from '../../support/arbitraries';
import { expectValueClose } from '../../support/tolerance';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;
const UNKNOWN_ID = '(unknown)';
const BILLING_PERIOD_DAYS = 30;
const MAX_BILLING_PERIOD = 366;
const WATT_HOURS_PER_KWH = 1000;
const PERCENT = 100;

function settingsFor(tariffPerKwh: number, billingPeriodDays = BILLING_PERIOD_DAYS) {
  return { tariffPerKwh, currency: 'IDR', billingPeriodDays, isExampleTariff: false } as const;
}

function appliance(overrides: Partial<Appliance> = {}): Appliance {
  return {
    id: 'a-1',
    name: 'Test appliance',
    category: 'Other',
    powerWatts: 100,
    hoursPerDay: 1,
    daysPerPeriod: 10,
    quantity: 1,
    ...overrides,
  };
}

/** Same operation order as the Energy_Calculator, written out in the test as the oracle. */
function formulaEnergy(entry: Appliance): number {
  return (
    (entry.powerWatts * entry.hoursPerDay * entry.daysPerPeriod * entry.quantity) /
    WATT_HOURS_PER_KWH
  );
}

/** The summary inside a successful outcome; fails the test for anything else. */
function summaryOf(outcome: CalcOutcome<BaselineSummary>): BaselineSummary {
  if (outcome.ok) {
    return outcome.value;
  }
  return expect.fail(`expected a summary, got ${JSON.stringify(outcome)}`);
}

/** The number inside a guarded value; fails the test for `null` and Out_Of_Range_Results. */
function numberOf(value: GuardedPercentage, context = ''): number {
  if (typeof value === 'number') {
    return value;
  }
  return expect.fail(`expected a number, got ${JSON.stringify(value)} ${context}`);
}

function deepFreeze<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function demoSummary(appliances: readonly Appliance[] = DEMO_DATA.appliances): BaselineSummary {
  return summaryOf(buildBaselineSummary(appliances, DEMO_DATA.settings));
}

/** An Appliance with exactly 43,920,000 kWh at billing period 366 (6.15, 37.8). */
function upperBound(id: string, category: ApplianceCategory = 'Other'): Appliance {
  return appliance({
    id,
    name: 'Upper bound',
    category,
    powerWatts: 50_000,
    hoursPerDay: 24,
    daysPerPeriod: MAX_BILLING_PERIOD,
    quantity: 100,
  });
}

function upperBounds(count: number, category: ApplianceCategory, idPrefix: string): Appliance[] {
  return Array.from({ length: count }, (_, index) => upperBound(`${idPrefix}-${index}`, category));
}

/** 100 W × 1 h × 10 days / 1000 = exactly 1 kWh. */
function oneKwh(id: string, category: ApplianceCategory = 'Cooling'): Appliance {
  return appliance({ id, name: 'One kWh', category });
}

describe('buildBaselineSummary: reference Baseline (29.11 as numbers, 13.1–13.7)', () => {
  const summary = demoSummary();

  it('counts 3 Appliances and totals 138.6 kWh and 207,900 Rp at 1,500 per kWh', () => {
    expect(summary.applianceCount).toBe(3);
    expectValueClose(numberOf(summary.totalEnergyKwh), 138.6);
    expectValueClose(numberOf(summary.totalEstimatedCost), 207_900);
  });

  it('ranks AC, Laptop, LED lamp with 120, 15.6 and 3 kWh and ranks 1, 2, 3', () => {
    expect(summary.ranking.map((entry) => entry.name)).toStrictEqual(['AC', 'Laptop', 'LED lamp']);
    expect(summary.ranking.map((entry) => entry.rank)).toStrictEqual([1, 2, 3]);
    expect(summary.ranking.map((entry) => entry.applianceId)).toStrictEqual([
      'demo-ac',
      'demo-laptop',
      'demo-led-lamp',
    ]);
    [120, 15.6, 3].forEach((expected, index) => {
      expectValueClose(numberOf(summary.ranking[index]?.energyKwh ?? null), expected);
    });
  });

  it('gives each Appliance its cost (energy × 1,500) and its share of the total cost', () => {
    const costs = [180_000, 23_400, 4_500];
    costs.forEach((expected, index) => {
      const entry = summary.ranking[index];
      expectValueClose(numberOf(entry?.estimatedCost ?? null), expected);
      expectValueClose(numberOf(entry?.costSharePercent ?? null), (expected / 207_900) * PERCENT);
    });
    const shareSum = summary.ranking.reduce(
      (sum, entry) => sum + numberOf(entry.costSharePercent),
      0
    );
    expectValueClose(shareSum, PERCENT);
  });

  it('selects AC as the highest consumer, the same entry as ranking[0]', () => {
    expect(summary.highestConsumer).toBe(summary.ranking[0]);
    expect(summary.highestConsumer?.name).toBe('AC');
  });

  it('lists the category totals Cooling 120, Computing 15.6, Lighting 3 as numbers (29.11)', () => {
    expect(summary.categories.map((entry) => entry.category)).toStrictEqual([
      'Cooling',
      'Computing',
      'Lighting',
    ]);
    [120, 15.6, 3].forEach((expected, index) => {
      expectValueClose(numberOf(summary.categories[index]?.energyKwh ?? null), expected);
    });
  });

  it('gives each category its share of the total energy: (category / total) × 100 (13.7)', () => {
    [120, 15.6, 3].forEach((energy, index) => {
      expectValueClose(
        numberOf(summary.categories[index]?.sharePercent ?? null),
        (energy / 138.6) * PERCENT
      );
    });
    // 120 / 138.6 × 100 is the "86,6%" of requirement 13.7.
    expect(numberOf(summary.categories[0]?.sharePercent ?? null)).toBeCloseTo(86.6, 1);
    const shareSum = summary.categories.reduce(
      (sum, entry) => sum + numberOf(entry.sharePercent),
      0
    );
    expectValueClose(shareSum, PERCENT);
  });
});

describe('buildBaselineSummary: deleting an Appliance (3.5, 3.6)', () => {
  it('yields 18.6 kWh, 27,900 Rp, 2 Appliances and Laptop as highest consumer without AC', () => {
    const remaining = DEMO_DATA.appliances.filter((entry) => entry.id !== 'demo-ac');
    const summary = demoSummary(remaining);
    expectValueClose(numberOf(summary.totalEnergyKwh), 18.6);
    expectValueClose(numberOf(summary.totalEstimatedCost), 27_900);
    expect(summary.applianceCount).toBe(2);
    expect(summary.highestConsumer?.name).toBe('Laptop');
    expect(summary.ranking.map((entry) => entry.name)).toStrictEqual(['Laptop', 'LED lamp']);
  });

  it('omits the category that has no remaining Appliance and recomputes the shares', () => {
    const remaining = DEMO_DATA.appliances.filter((entry) => entry.id !== 'demo-ac');
    const summary = demoSummary(remaining);
    expect(summary.categories.map((entry) => entry.category)).toStrictEqual([
      'Computing',
      'Lighting',
    ]);
    expectValueClose(
      numberOf(summary.categories[0]?.sharePercent ?? null),
      (15.6 / 18.6) * PERCENT
    );
    expectValueClose(
      numberOf(summary.ranking[0]?.costSharePercent ?? null),
      (23_400 / 27_900) * PERCENT
    );
  });
});

describe('buildBaselineSummary: count, ranking and highest consumer (13.3–13.6)', () => {
  it('counts records, not quantity (A-29)', () => {
    const summary = demoSummary([appliance({ id: 'a', quantity: 100 }), appliance({ id: 'b' })]);
    expect(summary.applianceCount).toBe(2);
  });

  it('ranks by energy, then name by code unit, then id, with 1-based ranks (13.5, 13.6)', () => {
    const list = [
      appliance({ id: 'low', name: 'Low', powerWatts: 50 }),
      appliance({ id: 'c', name: 'a' }),
      appliance({ id: 'b2', name: 'B' }),
      appliance({ id: 'b1', name: 'B' }),
      appliance({ id: 'top', name: 'Top', powerWatts: 500 }),
    ];
    const summary = demoSummary(list);
    // Capital 'B' sorts before lowercase 'a' by code unit; equal names fall back to the id.
    expect(summary.ranking.map((entry) => entry.applianceId)).toStrictEqual([
      'top',
      'b1',
      'b2',
      'c',
      'low',
    ]);
    expect(summary.ranking.map((entry) => entry.rank)).toStrictEqual([1, 2, 3, 4, 5]);
    expect(summary.highestConsumer).toBe(summary.ranking[0]);
    expect(summary.highestConsumer?.applianceId).toBe('top');
  });

  it('copies name, category and id of each Appliance into its ranking entry', () => {
    const entry = demoSummary([appliance({ id: 'x', name: 'Fridge', category: 'Kitchen' })])
      .ranking[0];
    expect(entry).toMatchObject({ applianceId: 'x', name: 'Fridge', category: 'Kitchen', rank: 1 });
  });

  it('computes the total cost from the unrounded total energy, not as a sum of parts (10.2)', () => {
    const list = [
      appliance({ id: 'a', powerWatts: 0.1, hoursPerDay: 0.01 }),
      appliance({ id: 'b', powerWatts: 0.7, hoursPerDay: 0.03 }),
      appliance({ id: 'c', powerWatts: 1.9, hoursPerDay: 0.07 }),
    ];
    const summary = demoSummary(list);
    const total = numberOf(summary.totalEnergyKwh);
    expect(numberOf(summary.totalEstimatedCost)).toBe(total * 1500);
  });
});

describe('buildBaselineSummary: categories (13.7, 3.6, DP-8)', () => {
  it('lists only non-empty categories, by energy descending', () => {
    const summary = demoSummary([
      appliance({ id: 'k', category: 'Kitchen', powerWatts: 200 }),
      appliance({ id: 'e', category: 'Entertainment', powerWatts: 300 }),
      appliance({ id: 'k2', category: 'Kitchen', powerWatts: 50 }),
    ]);
    expect(summary.categories.map((entry) => entry.category)).toStrictEqual([
      'Entertainment',
      'Kitchen',
    ]);
    // Kitchen sums its two Appliances: (200 + 50) W × 1 h × 10 days / 1000 = 2.5 kWh.
    expectValueClose(numberOf(summary.categories[1]?.energyKwh ?? null), 2.5);
  });

  it('breaks an exact energy tie in the canonical category order', () => {
    const list = [...APPLIANCE_CATEGORIES]
      .reverse()
      .map((category) => appliance({ id: `id-${category}`, name: category, category }));
    const summary = demoSummary(list);
    expect(summary.categories.map((entry) => entry.category)).toStrictEqual([
      ...APPLIANCE_CATEGORIES,
    ]);
  });

  it('sums each category left to right in list order', () => {
    const list = [
      appliance({ id: 'a', category: 'Lighting', powerWatts: 0.1, hoursPerDay: 0.01 }),
      appliance({ id: 'b', category: 'Lighting', powerWatts: 0.7, hoursPerDay: 0.03 }),
      appliance({ id: 'c', category: 'Lighting', powerWatts: 1.9, hoursPerDay: 0.07 }),
    ];
    const expected = list.reduce((sum, entry) => sum + formulaEnergy(entry), 0);
    expect(numberOf(demoSummary(list).categories[0]?.energyKwh ?? null)).toBe(expected);
  });
});

describe('buildBaselineSummary: tariff 0 and -0 (DP-24, 8.7)', () => {
  const list = [appliance({ id: 'a' }), appliance({ id: 'b', category: 'Cooling' })];

  it('gives every cost 0 and every cost share null at a tariff of 0', () => {
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(0)));
    expect(Object.is(summary.totalEstimatedCost, 0)).toBe(true);
    for (const entry of summary.ranking) {
      expect(Object.is(entry.estimatedCost, 0)).toBe(true);
      expect(entry.costSharePercent).toBeNull();
    }
    // The category shares do not depend on the tariff.
    expect(summary.categories.every((entry) => typeof entry.sharePercent === 'number')).toBe(true);
  });

  it('returns +0, never -0, for a tariff of -0', () => {
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(-0)));
    expect(Object.is(summary.totalEstimatedCost, 0)).toBe(true);
    expect(summary.ranking.every((entry) => Object.is(entry.estimatedCost, 0))).toBe(true);
    expect(summary.ranking.every((entry) => entry.costSharePercent === null)).toBe(true);
  });
});

describe('buildBaselineSummary: empty list (13.8)', () => {
  it('returns count 0, totals 0, no highest consumer, no ranking and no categories', () => {
    const summary = summaryOf(buildBaselineSummary([], settingsFor(1500)));
    expect(summary).toStrictEqual({
      applianceCount: 0,
      totalEnergyKwh: 0,
      totalEstimatedCost: 0,
      ranking: [],
      highestConsumer: null,
      categories: [],
    });
    expect(Object.is(summary.totalEstimatedCost, 0)).toBe(true);
  });

  it('does the same at a tariff of 0', () => {
    const summary = summaryOf(buildBaselineSummary([], settingsFor(0)));
    expect(summary.totalEstimatedCost).toBe(0);
    expect(summary.highestConsumer).toBeNull();
  });
});

describe('buildBaselineSummary: invalid settings (OD-03, OD-04, OD-05)', () => {
  function settingsErrorKeys(settings: unknown): string[] {
    const outcome = buildBaselineSummary([appliance()], settings);
    if (outcome.ok || outcome.error.kind !== 'invalidSettings') {
      return expect.fail(`expected invalidSettings, got ${JSON.stringify(outcome)}`);
    }
    return Object.keys(outcome.error.errors).sort();
  }

  it('keys the error by the failing tariff', () => {
    for (const tariffPerKwh of [-1, -0.01, Number.NaN, Number.POSITIVE_INFINITY, '1500', null]) {
      expect(settingsErrorKeys({ ...settingsFor(1500), tariffPerKwh })).toStrictEqual([
        'tariffPerKwh',
      ]);
    }
  });

  it('keys the error by the failing billing period', () => {
    for (const billingPeriodDays of [0, 367, 30.5, -1, Number.NaN, '30', undefined]) {
      expect(settingsErrorKeys({ ...settingsFor(1500), billingPeriodDays })).toStrictEqual([
        'billingPeriodDays',
      ]);
    }
  });

  it('keys the error by both fields when both fail', () => {
    expect(settingsErrorKeys({ tariffPerKwh: -1, billingPeriodDays: 0 })).toStrictEqual([
      'billingPeriodDays',
      'tariffPerKwh',
    ]);
  });

  it('keys the error by both fields for a settings value that is not an object', () => {
    for (const settings of [null, undefined, 42, 'settings', [], true]) {
      expect(settingsErrorKeys(settings)).toStrictEqual(['billingPeriodDays', 'tariffPerKwh']);
    }
  });

  it('accepts settings without a currency or with another `isExampleTariff` (OD-05)', () => {
    const outcome = buildBaselineSummary([appliance()], {
      tariffPerKwh: 1500,
      billingPeriodDays: 30,
    });
    expect(outcome.ok).toBe(true);
  });

  it('accepts a tariff above the Settings maximum and below its two-decimal rule (OD-04)', () => {
    expect(buildBaselineSummary([appliance()], settingsFor(100_000.01)).ok).toBe(true);
    expect(buildBaselineSummary([appliance()], settingsFor(0.001)).ok).toBe(true);
  });

  it('reports invalid settings before invalid Appliances (OD-03)', () => {
    const outcome = buildBaselineSummary([{ id: 'bad' }, null], {
      tariffPerKwh: -1,
      billingPeriodDays: 30,
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.kind).toBe('invalidSettings');
      expect(Object.keys('errors' in outcome.error ? outcome.error.errors : {})).toStrictEqual([
        'tariffPerKwh',
      ]);
    }
  });
});

describe('buildBaselineSummary: invalid Appliances (9.7, OD-02, OD-03)', () => {
  const settings = settingsFor(1500);

  it('returns one `invalidAppliances` error keyed by id with the Validator errors, no partial result', () => {
    const badName = appliance({ id: 'bad-name', name: '' });
    const badPower = appliance({ id: 'bad-power', powerWatts: -5 });
    const outcome = buildBaselineSummary([appliance({ id: 'ok' }), badName, badPower], settings);
    expect(outcome).toStrictEqual({
      ok: false,
      error: {
        kind: 'invalidAppliances',
        applianceErrors: {
          'bad-name': validateAppliance(badName, { billingPeriodDays: 30 }).errors,
          'bad-power': validateAppliance(badPower, { billingPeriodDays: 30 }).errors,
        },
      },
    });
  });

  it('checks `daysPerPeriod` against the billing period of the settings', () => {
    const tooLong = appliance({ id: 'long', daysPerPeriod: 31 });
    const outcome = buildBaselineSummary([tooLong], settings);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok && outcome.error.kind === 'invalidAppliances') {
      expect(Object.keys(outcome.error.applianceErrors.long ?? {})).toStrictEqual([
        'daysPerPeriod',
      ]);
    }
    expect(buildBaselineSummary([tooLong], settingsFor(1500, 31)).ok).toBe(true);
  });

  it('keys a candidate whose id is not a string by "(unknown)" and keeps the first error of a repeated key', () => {
    const first = { id: 'dup', name: '' };
    const second = { id: 'dup', name: 'x', category: 'nope' };
    const noId = { name: 'no id' };
    const numericId = { id: 7 };
    const outcome = buildBaselineSummary([first, second, noId, numericId, null, 5], settings);
    expect(outcome).toStrictEqual({
      ok: false,
      error: {
        kind: 'invalidAppliances',
        applianceErrors: {
          dup: validateAppliance(first, { billingPeriodDays: 30 }).errors,
          [UNKNOWN_ID]: validateAppliance(noId, { billingPeriodDays: 30 }).errors,
        },
      },
    });
  });
});

describe('buildBaselineSummary: out-of-range values (39.2, 39.7, OD-01, OD-06)', () => {
  it('gives the Appliance cost and its share its `applianceId`, and the total cost none (OD-01)', () => {
    const summary = summaryOf(buildBaselineSummary([upperBound('big')], settingsFor(100_000, 366)));
    const entry = summary.ranking[0];
    expect(entry?.estimatedCost).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEstimatedCost',
      limit: 'maxCostIdr',
      applianceId: 'big',
    });
    expect(entry?.costSharePercent).toStrictEqual({
      kind: 'outOfRange',
      field: 'costSharePercent',
      limit: 'maxCostIdr',
      applianceId: 'big',
    });
    expect(summary.totalEstimatedCost).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxCostIdr',
    });
    // The energy values do not depend on the cost: they stay numbers (OD-06).
    expect(entry?.energyKwh).toBe(43_920_000);
    expect(summary.categories[0]?.sharePercent).toBe(PERCENT);
  });

  it('gives a numeric cost its share as out of range when the total cost is out of range', () => {
    const summary = summaryOf(
      buildBaselineSummary([upperBound('A'), oneKwh('B')], settingsFor(100_000, 366))
    );
    const small = summary.ranking.find((entry) => entry.applianceId === 'B');
    expect(small?.estimatedCost).toBe(100_000);
    expect(small?.costSharePercent).toStrictEqual({
      kind: 'outOfRange',
      field: 'costSharePercent',
      limit: 'maxCostIdr',
      applianceId: 'B',
    });
  });

  it('propagates an out-of-range total energy to the total cost, the shares and the category', () => {
    // 23 × 43,920,000 = 1,010,160,000 kWh in 'Other' exceeds Max_Energy_Kwh (1,000,000,000).
    const list = [...upperBounds(23, 'Other', 'ub'), oneKwh('small')];
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(1500, 366)));
    expect(summary.totalEnergyKwh).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEnergyKwh',
      limit: 'maxEnergyKwh',
    });
    expect(summary.totalEstimatedCost).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxEnergyKwh',
    });
    expect(summary.applianceCount).toBe(24);
    expect(summary.categories.map((entry) => entry.category)).toStrictEqual(['Other', 'Cooling']);
    expect(summary.categories[0]).toStrictEqual({
      category: 'Other',
      energyKwh: {
        kind: 'outOfRange',
        field: 'categoryEnergyKwh',
        limit: 'maxEnergyKwh',
        category: 'Other',
      },
      sharePercent: {
        kind: 'outOfRange',
        field: 'categorySharePercent',
        limit: 'maxEnergyKwh',
        category: 'Other',
      },
    });
    // The small category is a number, but its share needs the out-of-range total.
    expect(summary.categories[1]).toStrictEqual({
      category: 'Cooling',
      energyKwh: 1,
      sharePercent: {
        kind: 'outOfRange',
        field: 'categorySharePercent',
        limit: 'maxEnergyKwh',
        category: 'Cooling',
      },
    });
    // Each Appliance keeps its numeric energy and cost; only the share is out of range.
    const first = summary.ranking[0];
    expect(first?.energyKwh).toBe(43_920_000);
    expect(typeof first?.estimatedCost).toBe('number');
    expect(first?.costSharePercent).toStrictEqual({
      kind: 'outOfRange',
      field: 'costSharePercent',
      limit: 'maxEnergyKwh',
      applianceId: first?.applianceId,
    });
    expect(summary.highestConsumer).toBe(first);
  });

  it('orders categories whose totals are out of range by their raw sums', () => {
    // Canonical order would put Cooling first; the raw sums (23 vs 24 × 43,920,000) put Other first.
    const list = [...upperBounds(23, 'Cooling', 'cool'), ...upperBounds(24, 'Other', 'other')];
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(1500, 366)));
    expect(summary.categories.map((entry) => entry.category)).toStrictEqual(['Other', 'Cooling']);
    expect(summary.categories.map((entry) => entry.energyKwh)).toStrictEqual([
      { kind: 'outOfRange', field: 'categoryEnergyKwh', limit: 'maxEnergyKwh', category: 'Other' },
      {
        kind: 'outOfRange',
        field: 'categoryEnergyKwh',
        limit: 'maxEnergyKwh',
        category: 'Cooling',
      },
    ]);
  });

  it('keeps a total energy of exactly Max_Energy_Kwh as a number (37.11)', () => {
    // 100 × 10,000,000 kWh, written as 50,000 W × 20 h × 100 days × 100 units at billing period 100.
    const tenMillion = (index: number): Appliance =>
      appliance({
        id: `m-${index}`,
        powerWatts: 50_000,
        hoursPerDay: 20,
        daysPerPeriod: 100,
        quantity: 100,
      });
    const list = Array.from({ length: 100 }, (_, index) => tenMillion(index));
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(1, 100)));
    expect(summary.totalEnergyKwh).toBe(MAX_ENERGY_KWH);
    expect(summary.categories[0]?.energyKwh).toBe(MAX_ENERGY_KWH);
    expect(summary.categories[0]?.sharePercent).toBe(PERCENT);
  });
});

describe('buildBaselineSummary: purity', () => {
  it('does not modify its inputs and accepts deeply frozen ones', () => {
    const appliances = structuredClone(DEMO_DATA.appliances);
    const settings = structuredClone(DEMO_DATA.settings);
    const before = structuredClone({ appliances, settings });
    const outcome = buildBaselineSummary(deepFreeze(appliances), deepFreeze(settings));
    expect(outcome.ok).toBe(true);
    expect({ appliances, settings }).toStrictEqual(before);
  });

  it('is deterministic', () => {
    expect(buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings)).toStrictEqual(
      buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings)
    );
  });

  it('returns the same ranking and category order for any input order', () => {
    const list = [
      appliance({ id: 'a', name: 'B', category: 'Kitchen' }),
      appliance({ id: 'b', name: 'a', category: 'Kitchen' }),
      appliance({ id: 'c', name: 'B', category: 'Cooling', powerWatts: 300 }),
      appliance({ id: 'd', name: 'é', category: 'Other' }),
    ];
    const forward = demoSummary(list);
    const backward = demoSummary([...list].reverse());
    expect(backward.ranking).toStrictEqual(forward.ranking);
    expect(backward.categories).toStrictEqual(forward.categories);
    expect(backward.highestConsumer).toStrictEqual(forward.highestConsumer);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 18
// ---------------------------------------------------------------------------------------------

/** Every `daysPerPeriod` of the data, so candidate periods can sit on both sides of each value. */
function daysInData(data: PersistedData): number[] {
  const fromAppliances = data.appliances.map((entry) => entry.daysPerPeriod);
  const fromOverrides = data.scenarios.flatMap((scenario) =>
    Object.values(scenario.applianceOverrides).flatMap((override) =>
      override.daysPerPeriod === undefined ? [] : [override.daysPerPeriod]
    )
  );
  return [...fromAppliances, ...fromOverrides];
}

/** Data and a candidate billing period of 1–366, often one below, on or one above a stored value. */
const arbDataAndCandidate: fc.Arbitrary<readonly [PersistedData, number]> = arbPersistedData.chain(
  (data) => {
    const nearStored = daysInData(data)
      .flatMap((days) => [days - 1, days, days + 1])
      .filter((days) => days >= 1 && days <= MAX_BILLING_PERIOD);
    const anyPeriod = fc.integer({ min: 1, max: MAX_BILLING_PERIOD });
    return fc.tuple(
      fc.constant(data),
      nearStored.length === 0
        ? anyPeriod
        : fc.oneof(
            { weight: 1, arbitrary: anyPeriod },
            { weight: 2, arbitrary: fc.constantFrom(...nearStored) }
          )
    );
  }
);

describe('Property 18: Billing-period reduction check is exact', () => {
  // Feature: plugwise, Property 18: Billing-period reduction check is exact
  // **Validates: Requirements 8.5**
  it('lists exactly the Appliances and Scenario Overrides with `daysPerPeriod` above the candidate, and is null otherwise', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbDataAndCandidate, ([data, candidate]) => {
        const context = JSON.stringify({ data, candidate });
        const conflict = checkBillingPeriodReduction(data, candidate);

        // Oracle, written without the code under test: filter by the condition of 8.5.
        const expectedAppliances = data.appliances
          .filter((entry) => entry.daysPerPeriod > candidate)
          .map((entry) => ({ id: entry.id, name: entry.name, daysPerPeriod: entry.daysPerPeriod }));
        const expectedScenarios = data.scenarios.flatMap((scenario) => {
          const ids = Object.entries(scenario.applianceOverrides)
            .filter(([, override]) => (override.daysPerPeriod ?? 0) > candidate)
            .map(([id]) => id);
          const inListOrder = data.appliances
            .map((entry) => entry.id)
            .filter((id) => ids.includes(id));
          return inListOrder.length === 0
            ? []
            : [{ id: scenario.id, name: scenario.name, applianceIds: inListOrder }];
        });

        if (expectedAppliances.length === 0 && expectedScenarios.length === 0) {
          expect(conflict, context).toBeNull();
        } else {
          expect(conflict, context).toStrictEqual({
            appliances: expectedAppliances,
            scenarios: expectedScenarios,
          });
        }
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 19
// ---------------------------------------------------------------------------------------------

/**
 * Turns the Appliances after the first into ties: copies of an earlier one's name and energy
 * inputs, of its name only, or of its energy inputs only (ids stay unique and valid).
 */
function withTies(list: readonly Appliance[], picks: readonly number[]): Appliance[] {
  const TIE_MODES = 4;
  return list.map((entry, index) => {
    const pick = picks[index] ?? 0;
    const source = list[index === 0 ? 0 : Math.floor(pick / TIE_MODES) % index];
    if (source === undefined || index === 0) {
      return entry;
    }
    const energyInputs = {
      powerWatts: source.powerWatts,
      hoursPerDay: source.hoursPerDay,
      daysPerPeriod: source.daysPerPeriod,
      quantity: source.quantity,
    };
    switch (pick % TIE_MODES) {
      case 0:
        return { ...entry, ...energyInputs, name: source.name };
      case 1:
        return { ...entry, name: source.name };
      case 2:
        return { ...entry, ...energyInputs };
      default:
        return entry;
    }
  });
}

const arbSettingsAndTiedList: fc.Arbitrary<{
  readonly settings: PersistedData['settings'];
  readonly appliances: Appliance[];
}> = arbSettings.chain((settings) =>
  arbApplianceList(settings.billingPeriodDays, 1)
    .chain((list) =>
      fc
        .array(fc.nat({ max: 400 }), { minLength: list.length, maxLength: list.length })
        .map((picks) => withTies(list, picks))
    )
    .map((appliances) => ({ settings, appliances }))
);

/** Plain `<` compares UTF-16 code units, the order of 13.5 (A-15). */
function codeUnitOrder(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

describe('Property 19: Ranking and highest consumer', () => {
  // Feature: plugwise, Property 19: Ranking and highest consumer
  // **Validates: Requirements 13.4, 13.5, 13.6**
  it('orders a permutation of the Appliances by energy, name and id, and picks the first as highest consumer', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbSettingsAndTiedList, ({ settings, appliances }) => {
        const context = JSON.stringify({ settings, appliances });
        const summary = summaryOf(buildBaselineSummary(appliances, settings));
        const { ranking } = summary;

        // Permutation: every Appliance exactly once, ranks 1..n.
        expect(ranking, context).toHaveLength(appliances.length);
        expect(
          ranking.map((entry) => entry.rank),
          context
        ).toStrictEqual(appliances.map((_, index) => index + 1));
        expect(ranking.map((entry) => entry.applianceId).sort(), context).toStrictEqual(
          appliances.map((entry) => entry.id).sort()
        );

        // Order: energy descending, then name by code unit, then id by code unit.
        const byId = new Map(appliances.map((entry) => [entry.id, entry]));
        const energies = ranking.map((entry) => numberOf(entry.energyKwh, context));
        ranking.forEach((entry, index) => {
          const source = byId.get(entry.applianceId);
          expect(source, context).toBeDefined();
          if (source !== undefined) {
            expectValueClose(energies[index] ?? Number.NaN, formulaEnergy(source));
          }
        });
        for (let index = 1; index < ranking.length; index += 1) {
          const previous = ranking[index - 1];
          const current = ranking[index];
          const previousEnergy = energies[index - 1] ?? Number.NaN;
          const currentEnergy = energies[index] ?? Number.NaN;
          if (previous === undefined || current === undefined) {
            expect.fail(context);
          } else if (previousEnergy !== currentEnergy) {
            expect(previousEnergy, context).toBeGreaterThan(currentEnergy);
          } else if (previous.name !== current.name) {
            expect(codeUnitOrder(previous.name, current.name), context).toBe(-1);
          } else {
            expect(codeUnitOrder(previous.applianceId, current.applianceId), context).toBe(-1);
          }
        }

        // Highest consumer: the first entry, with the maximum energy.
        expect(summary.highestConsumer, context).toBe(ranking[0]);
        expect(summary.highestConsumer?.rank, context).toBe(1);
        expect(summary.highestConsumer?.energyKwh, context).toBe(Math.max(...energies));

        // The order does not depend on the input order.
        const reversed = summaryOf(buildBaselineSummary([...appliances].reverse(), settings));
        expect(
          reversed.ranking.map((entry) => entry.applianceId),
          context
        ).toStrictEqual(ranking.map((entry) => entry.applianceId));
        expect(reversed.highestConsumer?.applianceId, context).toBe(
          summary.highestConsumer?.applianceId
        );
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 20
// ---------------------------------------------------------------------------------------------

const arbSettingsAndList: fc.Arbitrary<{
  readonly settings: PersistedData['settings'];
  readonly appliances: Appliance[];
}> = arbSettings.chain((settings) =>
  arbApplianceList(settings.billingPeriodDays).map((appliances) => ({ settings, appliances }))
);

describe('Property 20: Category totals partition the Baseline', () => {
  // Feature: plugwise, Property 20: Category totals partition the Baseline
  // **Validates: Requirements 13.7, 14.3, 3.6**
  it('lists exactly the non-empty categories, whose totals and shares add up to the Baseline', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbSettingsAndList, ({ settings, appliances }) => {
        const context = JSON.stringify({ settings, appliances });
        const summary = summaryOf(buildBaselineSummary(appliances, settings));
        const { categories } = summary;
        const totalEnergy = numberOf(summary.totalEnergyKwh, context);

        // Exactly the categories that have an Appliance, each once.
        const present = APPLIANCE_CATEGORIES.filter((category) =>
          appliances.some((entry) => entry.category === category)
        );
        expect(categories.map((entry) => entry.category).sort(), context).toStrictEqual(
          [...present].sort()
        );

        // Each total is the sum of its Appliances' energy in list order; every Appliance is counted once.
        let counted = 0;
        for (const entry of categories) {
          const members = appliances.filter((candidate) => candidate.category === entry.category);
          counted += members.length;
          expect(members.length, context).toBeGreaterThan(0);
          const expected = members.reduce((sum, member) => sum + formulaEnergy(member), 0);
          expectValueClose(numberOf(entry.energyKwh, context), expected);
        }
        expect(counted, context).toBe(appliances.length);

        // The totals partition the Baseline within the D-21 tolerance.
        const categorySum = categories.reduce(
          (sum, entry) => sum + numberOf(entry.energyKwh, context),
          0
        );
        expectValueClose(categorySum, totalEnergy);

        // Shares: (category / total) × 100, adding up to 100 within 1e-13 × 100 when the total is above 0.
        if (totalEnergy > 0) {
          for (const entry of categories) {
            expectValueClose(
              numberOf(entry.sharePercent, context),
              (numberOf(entry.energyKwh, context) / totalEnergy) * PERCENT
            );
          }
          const shareSum = categories.reduce(
            (sum, entry) => sum + numberOf(entry.sharePercent, context),
            0
          );
          expectValueClose(shareSum, PERCENT);
        } else {
          expect(categories, context).toStrictEqual([]);
        }

        // Order: energy descending, then the canonical category order.
        for (let index = 1; index < categories.length; index += 1) {
          const previous = categories[index - 1];
          const current = categories[index];
          if (previous === undefined || current === undefined) {
            expect.fail(context);
          } else {
            const previousEnergy = numberOf(previous.energyKwh, context);
            const currentEnergy = numberOf(current.energyKwh, context);
            if (previousEnergy === currentEnergy) {
              expect(APPLIANCE_CATEGORIES.indexOf(previous.category), context).toBeLessThan(
                APPLIANCE_CATEGORIES.indexOf(current.category)
              );
            } else {
              expect(previousEnergy, context).toBeGreaterThan(currentEnergy);
            }
          }
        }
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});
