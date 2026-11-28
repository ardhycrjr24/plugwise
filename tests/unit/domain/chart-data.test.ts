/**
 * Tests of the chart data (Task 11.4, design §8.5; requirements 14.1–14.4, 14.6, 14.8, 3.6; design
 * defaults DP-8, DP-24, DP-27; assumptions A-30, A-59) and Property 21.
 *
 * `buildChartData` only reshapes a `BaselineSummary`; it never recalculates or rounds. Most
 * examples therefore use summaries built by `buildBaselineSummary` from real Appliances, and a few
 * hand-written summaries for values that Appliances cannot produce (exact limits).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildBaselineSummary, buildChartData } from '@/domain/calculations';
import type { Appliance, ApplianceCategory } from '@/domain/models/appliance';
import type {
  BaselineSummary,
  CalcOutcome,
  CategoryEstimate,
  GuardedNumber,
  GuardedPercentage,
  RankedEstimate,
} from '@/domain/models/calculation';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { MAX_COST_IDR, MAX_ENERGY_KWH } from '@/domain/models/limits';
import { arbApplianceList, arbSettings } from '../../support/arbitraries';
import { expectValueClose } from '../../support/tolerance';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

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

function settingsFor(tariffPerKwh: number, billingPeriodDays = 30) {
  return { tariffPerKwh, currency: 'IDR', billingPeriodDays, isExampleTariff: false } as const;
}

/** The summary inside a successful outcome; fails the test for anything else. */
function summaryOf(outcome: CalcOutcome<BaselineSummary>): BaselineSummary {
  if (outcome.ok) {
    return outcome.value;
  }
  return expect.fail(`expected a summary, got ${JSON.stringify(outcome)}`);
}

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

function chartOf(appliances: readonly Appliance[], tariff = 1500) {
  return buildChartData(summaryOf(buildBaselineSummary(appliances, settingsFor(tariff))));
}

const outOfRangeEnergy: GuardedNumber = {
  kind: 'outOfRange',
  field: 'applianceEnergyKwh',
  limit: 'maxEnergyKwh',
};
const outOfRangeCost: GuardedNumber = {
  kind: 'outOfRange',
  field: 'applianceEstimatedCost',
  limit: 'maxCostIdr',
};

function ranked(
  index: number,
  name: string,
  energyKwh: GuardedNumber,
  estimatedCost: GuardedNumber,
  costSharePercent: GuardedPercentage
): RankedEstimate {
  return {
    applianceId: `id-${index}`,
    name,
    category: 'Other',
    energyKwh,
    estimatedCost,
    rank: index,
    costSharePercent,
  };
}

function summaryWith(
  ranking: readonly RankedEstimate[],
  categories: readonly CategoryEstimate[] = []
): BaselineSummary {
  return {
    applianceCount: ranking.length,
    totalEnergyKwh: 0,
    totalEstimatedCost: 0,
    ranking,
    highestConsumer: ranking[0] ?? null,
    categories,
  };
}

describe('buildChartData: reference Baseline (14.1–14.3)', () => {
  const summary = summaryOf(buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings));
  const chart = buildChartData(summary);

  it('builds the energy-by-Appliance chart with rank-prefixed labels, in ranking order', () => {
    expect(chart.energyByAppliance.rows).toStrictEqual([
      { key: 'demo-ac', label: '1. AC', value: 120 },
      { key: 'demo-laptop', label: '2. Laptop', value: 15.6 },
      { key: 'demo-led-lamp', label: '3. LED lamp', value: 3 },
    ]);
  });

  it('builds the cost chart with each cost and its share of the total cost', () => {
    const rows = chart.costByAppliance.rows;
    expect(rows.map((row) => row.key)).toStrictEqual(['demo-ac', 'demo-laptop', 'demo-led-lamp']);
    expect(rows.map((row) => row.label)).toStrictEqual(['1. AC', '2. Laptop', '3. LED lamp']);
    [180_000, 23_400, 4_500].forEach((expected, index) => {
      expectValueClose(numberOf(rows[index]?.value ?? null), expected);
      expectValueClose(numberOf(rows[index]?.sharePercent ?? null), (expected / 207_900) * 100);
    });
  });

  it('builds the category chart with the category name as key and label, in category order', () => {
    expect(chart.energyByCategory.rows).toStrictEqual([
      { key: 'Cooling', label: 'Cooling', value: 120 },
      { key: 'Computing', label: 'Computing', value: 15.6 },
      { key: 'Lighting', label: 'Lighting', value: 3 },
    ]);
  });

  it('has the same plotted points as rows when every value is a number', () => {
    expect(chart.energyByAppliance.plotted).toStrictEqual(chart.energyByAppliance.rows);
    expect(chart.costByAppliance.plotted).toStrictEqual(chart.costByAppliance.rows);
    expect(chart.energyByCategory.plotted).toStrictEqual(chart.energyByCategory.rows);
  });

  it('contains exactly the three series of the design', () => {
    expect(Object.keys(chart).sort()).toStrictEqual([
      'costByAppliance',
      'energyByAppliance',
      'energyByCategory',
    ]);
  });
});

describe('buildChartData: values and labels', () => {
  it('copies the summary values exactly, with no rounding (39.4, 14.4)', () => {
    // 40 W × 0.1 h × 1 day / 1000 = 0.004 kWh and 0.012 kWh for the second: both below the display precision.
    const list = [
      appliance({ id: 'a', name: 'Tiny', powerWatts: 120, hoursPerDay: 0.1, daysPerPeriod: 1 }),
      appliance({ id: 'b', name: 'Tinier', powerWatts: 40, hoursPerDay: 0.1, daysPerPeriod: 1 }),
    ];
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(1500)));
    const chart = buildChartData(summary);
    expect(summary.ranking.map((entry) => entry.energyKwh)).toStrictEqual([0.012, 0.004]);
    chart.energyByAppliance.rows.forEach((row, index) => {
      expect(row.value).toBe(summary.ranking[index]?.energyKwh);
    });
    chart.costByAppliance.rows.forEach((row, index) => {
      expect(row.value).toBe(summary.ranking[index]?.estimatedCost);
      expect(row.sharePercent).toBe(summary.ranking[index]?.costSharePercent);
    });
    chart.energyByCategory.rows.forEach((row, index) => {
      expect(row.value).toBe(summary.categories[index]?.energyKwh);
    });
  });

  it('numbers Appliances with the same name by rank, so labels and keys stay unique (A-30)', () => {
    const chart = chartOf([
      appliance({ id: 'x', name: 'Fan' }),
      appliance({ id: 'y', name: 'Fan' }),
      appliance({ id: 'z', name: 'Fan' }),
    ]);
    expect(chart.energyByAppliance.rows.map((row) => row.label)).toStrictEqual([
      '1. Fan',
      '2. Fan',
      '3. Fan',
    ]);
    expect(chart.energyByAppliance.rows.map((row) => row.key)).toStrictEqual(['x', 'y', 'z']);
  });

  it('keeps unusual names in the label as they are', () => {
    const chart = chartOf([appliance({ id: 'x', name: '  Ünï 😀 "AC" <b>  ' })]);
    expect(chart.energyByAppliance.rows[0]?.label).toBe('1.   Ünï 😀 "AC" <b>  ');
  });

  it('labels a rank above 9 with its full number', () => {
    const list = Array.from({ length: 12 }, (_, index) =>
      appliance({ id: `id-${String(index).padStart(2, '0')}`, name: 'Lamp' })
    );
    const labels = chartOf(list).energyByAppliance.rows.map((row) => row.label);
    expect(labels[9]).toBe('10. Lamp');
    expect(labels[11]).toBe('12. Lamp');
  });

  it('lists only the non-empty categories (3.6, 14.3)', () => {
    const categories: ApplianceCategory[] = ['Kitchen', 'Other'];
    const chart = chartOf(categories.map((category) => appliance({ id: category, category })));
    expect(chart.energyByCategory.rows.map((row) => row.key)).toStrictEqual(['Kitchen', 'Other']);
  });

  it('gives a null cost share when the total cost is 0 (DP-24)', () => {
    const chart = chartOf([appliance({ id: 'a' })], 0);
    expect(chart.costByAppliance.rows).toStrictEqual([
      { key: 'a', label: '1. Test appliance', value: 0, sharePercent: null },
    ]);
    expect(chart.costByAppliance.plotted).toHaveLength(1);
  });
});

describe('buildChartData: out-of-range values are rows but not plotted (DP-27)', () => {
  it('keeps an out-of-range energy and cost in `rows` and leaves them out of `plotted`', () => {
    const summary = summaryWith(
      [
        ranked(1, 'Huge', outOfRangeEnergy, outOfRangeCost, outOfRangeCost),
        ranked(2, 'Small', 2, 3, 50),
        ranked(3, 'Costly', 1, outOfRangeCost, outOfRangeCost),
      ],
      [
        { category: 'Other', energyKwh: outOfRangeEnergy, sharePercent: null },
        { category: 'Cooling', energyKwh: 4, sharePercent: 40 },
      ]
    );
    const chart = buildChartData(summary);
    expect(chart.energyByAppliance.rows.map((row) => row.value)).toStrictEqual([
      outOfRangeEnergy,
      2,
      1,
    ]);
    expect(chart.energyByAppliance.plotted.map((row) => row.label)).toStrictEqual([
      '2. Small',
      '3. Costly',
    ]);
    expect(chart.costByAppliance.rows).toHaveLength(3);
    expect(chart.costByAppliance.rows[0]?.sharePercent).toBe(outOfRangeCost);
    expect(chart.costByAppliance.plotted.map((row) => row.key)).toStrictEqual(['id-2']);
    expect(chart.costByAppliance.plotted[0]?.sharePercent).toBe(50);
    expect(chart.energyByCategory.rows.map((row) => row.key)).toStrictEqual(['Other', 'Cooling']);
    expect(chart.energyByCategory.plotted.map((row) => row.key)).toStrictEqual(['Cooling']);
  });

  it('handles an out-of-range value that comes from real Appliances', () => {
    const list = Array.from({ length: 23 }, (_, index) =>
      appliance({
        id: `ub-${index}`,
        name: 'Upper bound',
        powerWatts: 50_000,
        hoursPerDay: 24,
        daysPerPeriod: 366,
        quantity: 100,
      })
    );
    const summary = summaryOf(buildBaselineSummary(list, settingsFor(1500, 366)));
    const chart = buildChartData(summary);
    // 23 Appliances of 43,920,000 kWh: the category total is above Max_Energy_Kwh, each Appliance is not.
    expect(chart.energyByAppliance.plotted).toHaveLength(23);
    expect(chart.energyByCategory.rows).toHaveLength(1);
    expect(chart.energyByCategory.plotted).toStrictEqual([]);
  });

  it('plots a value exactly at its limit', () => {
    const chart = buildChartData(
      summaryWith(
        [ranked(1, 'Limit', MAX_ENERGY_KWH, MAX_COST_IDR, 100)],
        [{ category: 'Other', energyKwh: MAX_ENERGY_KWH, sharePercent: 100 }]
      )
    );
    expect(chart.energyByAppliance.plotted.map((row) => row.value)).toStrictEqual([MAX_ENERGY_KWH]);
    expect(chart.costByAppliance.plotted.map((row) => row.value)).toStrictEqual([MAX_COST_IDR]);
    expect(chart.energyByCategory.plotted.map((row) => row.value)).toStrictEqual([MAX_ENERGY_KWH]);
  });

  it('plots a value of 0', () => {
    const chart = buildChartData(summaryWith([ranked(1, 'Zero', 0, 0, null)]));
    expect(chart.energyByAppliance.plotted).toHaveLength(1);
    expect(chart.costByAppliance.plotted).toHaveLength(1);
  });
});

describe('buildChartData: empty summary and purity', () => {
  it('returns three empty series for an empty summary (14.5)', () => {
    const chart = chartOf([]);
    const empty = { rows: [], plotted: [] };
    expect(chart).toStrictEqual({
      energyByAppliance: empty,
      costByAppliance: empty,
      energyByCategory: empty,
    });
  });

  it('does not modify the summary and accepts a deeply frozen one', () => {
    const summary = summaryOf(buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings));
    const before = structuredClone(summary);
    buildChartData(deepFreeze(summary));
    expect(summary).toStrictEqual(before);
  });

  it('is deterministic', () => {
    const summary = summaryOf(buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings));
    expect(buildChartData(summary)).toStrictEqual(buildChartData(summary));
  });
});

// ---------------------------------------------------------------------------------------------
// Property 21
// ---------------------------------------------------------------------------------------------

const arbSettingsAndList = arbSettings.chain((settings) =>
  arbApplianceList(settings.billingPeriodDays).map((appliances) => ({ settings, appliances }))
);

describe('Property 21: Chart data matches summary data', () => {
  // Feature: plugwise, Property 21: Chart data matches summary data
  // **Validates: Requirements 14.1, 14.2, 14.4**
  it('has one point per Appliance in ranking order with the summary values, and sums to the totals', () => {
    let runs = 0;
    fc.assert(
      fc.property(arbSettingsAndList, ({ settings, appliances }) => {
        const context = JSON.stringify({ settings, appliances });
        const summary = summaryOf(buildBaselineSummary(appliances, settings));
        const chart = buildChartData(summary);
        const { ranking, categories } = summary;

        // 14.1 and 14.2: one point per Appliance, in ranking order, identical values.
        expect(chart.energyByAppliance.rows, context).toHaveLength(appliances.length);
        expect(chart.costByAppliance.rows, context).toHaveLength(appliances.length);
        ranking.forEach((entry, index) => {
          const energyRow = chart.energyByAppliance.rows[index];
          const costRow = chart.costByAppliance.rows[index];
          expect(energyRow?.key, context).toBe(entry.applianceId);
          expect(energyRow?.label, context).toBe(`${entry.rank}. ${entry.name}`);
          expect(energyRow?.value, context).toBe(entry.energyKwh);
          expect(costRow?.key, context).toBe(entry.applianceId);
          expect(costRow?.label, context).toBe(`${entry.rank}. ${entry.name}`);
          expect(costRow?.value, context).toBe(entry.estimatedCost);
          expect(costRow?.sharePercent, context).toBe(entry.costSharePercent);
        });

        // 14.3: one point per category, equal to the category total.
        expect(chart.energyByCategory.rows, context).toHaveLength(categories.length);
        categories.forEach((entry, index) => {
          expect(chart.energyByCategory.rows[index]?.key, context).toBe(entry.category);
          expect(chart.energyByCategory.rows[index]?.label, context).toBe(entry.category);
          expect(chart.energyByCategory.rows[index]?.value, context).toBe(entry.energyKwh);
        });

        // 14.4: the point values sum to the Dashboard totals within the energy and cost tolerances.
        // A generated list can have a total cost above Max_Cost_Idr (tariff up to 100,000): that total
        // is then an Out_Of_Range_Result with no number to compare, so only the numeric totals are summed.
        const sumOf = (rows: readonly { readonly value: GuardedNumber }[]): number =>
          rows.reduce((sum, row) => sum + numberOf(row.value, context), 0);
        expectValueClose(
          sumOf(chart.energyByAppliance.rows),
          numberOf(summary.totalEnergyKwh, context)
        );
        expectValueClose(
          sumOf(chart.energyByCategory.rows),
          numberOf(summary.totalEnergyKwh, context)
        );
        if (typeof summary.totalEstimatedCost === 'number') {
          expectValueClose(sumOf(chart.costByAppliance.rows), summary.totalEstimatedCost);
        } else {
          expect(summary.totalEstimatedCost, context).toMatchObject({
            kind: 'outOfRange',
            field: 'totalEstimatedCost',
          });
        }

        // `plotted` holds the numeric rows in row order (DP-27); here that is every row of the energy
        // charts, and every Appliance whose own cost is within Max_Cost_Idr.
        expect(chart.energyByAppliance.plotted, context).toStrictEqual(
          chart.energyByAppliance.rows
        );
        expect(chart.energyByCategory.plotted, context).toStrictEqual(chart.energyByCategory.rows);
        expect(chart.costByAppliance.plotted, context).toStrictEqual(
          chart.costByAppliance.rows.filter((row) => typeof row.value === 'number')
        );
        runs += 1;
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});
