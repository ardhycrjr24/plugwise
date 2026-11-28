/**
 * Calculation_Limit tests (Task 11.3; requirements 37.8, 37.11, 39.2, 39.7, 9.1, 10.7, D-14).
 *
 * - 37.8: the Appliance of 50,000 W, 24 h/day, 366 days, quantity 100 at billing period 366 has
 *   exactly 43,920,000 kWh; at a Tariff of 1,500 its cost is exactly 65,880,000,000; at a Tariff of
 *   100,000 the cost is an Out_Of_Range_Result (4,392,000,000,000 exceeds Max_Cost_Idr).
 *   OD-01 (design §4.4.1) says the per-Appliance cost carries `applianceId`. `calculateCost`
 *   receives an energy number, not an Appliance, so its result has `{ field, limit }` only; the id is
 *   added by `buildBaselineSummary` (Task 11.2); the OD-01 test below covers it.
 * - 37.11: for each Calculation_Limit a value equal to the limit is a number and a value above it
 *   is an Out_Of_Range_Result.
 */
import { describe, expect, it } from 'vitest';
import {
  buildBaselineSummary,
  calculateApplianceEnergy,
  calculateCost,
  calculateTotalCost,
  calculateTotalEnergy,
  guardCost,
  guardEnergy,
} from '@/domain/calculations';
import type { Appliance } from '@/domain/models/appliance';
import type {
  BaselineSummary,
  CalcOutcome,
  CalculationLimit,
  GuardedNumber,
} from '@/domain/models/calculation';
import {
  MAX_APPLIANCE_ENERGY_KWH,
  MAX_APPLIANCES,
  MAX_COST_IDR,
  MAX_ENERGY_KWH,
} from '@/domain/models/limits';

function numberOf(outcome: CalcOutcome<GuardedNumber>): number {
  if (outcome.ok && typeof outcome.value === 'number') {
    return outcome.value;
  }
  return expect.fail(`expected a number outcome, got ${JSON.stringify(outcome)}`);
}

/** The Appliance of 37.8: valid at billing period 366. */
const UPPER_BOUND: Appliance = {
  id: 'upper-bound',
  name: 'Upper bound',
  category: 'Other',
  powerWatts: 50_000,
  hoursPerDay: 24,
  daysPerPeriod: 366,
  quantity: 100,
};

/** 50,000 W × 20 h × 100 days × 100 units = exactly 10,000,000 kWh at billing period 100. */
function tenMillionKwh(index: number): Appliance {
  return {
    id: `ten-million-${index}`,
    name: `Ten million ${index}`,
    category: 'Other',
    powerWatts: 50_000,
    hoursPerDay: 20,
    daysPerPeriod: 100,
    quantity: 100,
  };
}

function settingsFor(
  tariffPerKwh: number,
  billingPeriodDays: number
): {
  readonly tariffPerKwh: number;
  readonly currency: 'IDR';
  readonly billingPeriodDays: number;
  readonly isExampleTariff: boolean;
} {
  return { tariffPerKwh, currency: 'IDR', billingPeriodDays, isExampleTariff: false };
}

function outOfRange(
  field: string,
  limit: CalculationLimit
): { kind: 'outOfRange'; field: string; limit: CalculationLimit } {
  return { kind: 'outOfRange', field, limit };
}

describe('37.8: the upper-bound Appliance', () => {
  it('has the exact Appliance_Energy of 43,920,000 kWh', () => {
    expect(calculateApplianceEnergy(UPPER_BOUND, 366)).toEqual({ ok: true, value: 43_920_000 });
    expect(MAX_APPLIANCE_ENERGY_KWH).toBe(43_920_000);
  });

  it('costs exactly 65,880,000,000 at a Tariff of 1,500', () => {
    const energy = numberOf(calculateApplianceEnergy(UPPER_BOUND, 366));
    expect(calculateCost(energy, 1500)).toEqual({ ok: true, value: 65_880_000_000 });
    expect(calculateTotalCost([UPPER_BOUND], settingsFor(1500, 366))).toEqual({
      ok: true,
      value: 65_880_000_000,
    });
  });

  it('has an Out_Of_Range_Result cost at a Tariff of 100,000 while its energy stays a number', () => {
    const energy = numberOf(calculateApplianceEnergy(UPPER_BOUND, 366));
    expect(energy).toBe(43_920_000);
    // OD-01: the per-Appliance `applianceId` is added in `buildBaselineSummary`, not here.
    expect(calculateCost(energy, 100_000)).toStrictEqual({
      ok: true,
      value: outOfRange('applianceEstimatedCost', 'maxCostIdr'),
    });
    // The 4,392,000,000,000 Rp product depends on no out-of-range value; it exceeds Max_Cost_Idr.
    expect(energy * 100_000).toBe(4_392_000_000_000);
    expect(energy * 100_000).toBeGreaterThan(MAX_COST_IDR);
  });

  it('gives an out-of-range total cost for that Appliance alone at a Tariff of 100,000', () => {
    expect(calculateTotalCost([UPPER_BOUND], settingsFor(100_000, 366))).toStrictEqual({
      ok: true,
      value: outOfRange('totalEstimatedCost', 'maxCostIdr'),
    });
  });

  it('is within Max_Energy_Kwh but 200 of them are not (39.1, 39.2)', () => {
    const list = Array.from({ length: MAX_APPLIANCES }, (_, index) => ({
      ...UPPER_BOUND,
      id: `upper-${index}`,
    }));
    expect(MAX_APPLIANCE_ENERGY_KWH).toBeLessThanOrEqual(MAX_ENERGY_KWH);
    expect(calculateTotalEnergy(list, 366)).toStrictEqual({
      ok: true,
      value: outOfRange('totalEnergyKwh', 'maxEnergyKwh'),
    });
  });
});

/** The summary inside a successful outcome; fails the test for anything else. */
function summaryOf(outcome: CalcOutcome<BaselineSummary>): BaselineSummary {
  if (outcome.ok) {
    return outcome.value;
  }
  return expect.fail(`expected a summary, got ${JSON.stringify(outcome)}`);
}
// OD-01 (design §4.4.1): `buildBaselineSummary` identifies an out-of-range per-Appliance cost with
// its `applianceId` (39.2); a total carries no `applianceId` (39.7); values that depend on no
// out-of-range result stay numbers (OD-06).
describe('OD-01: out-of-range per-Appliance cost through buildBaselineSummary (37.8, 39.2, 39.7)', () => {
  const settings = {
    tariffPerKwh: 100_000,
    billingPeriodDays: 366,
    currency: 'IDR',
    isExampleTariff: false,
  };
  it('identifies the 37.8 Appliance cost with its id while its energy stays a number', () => {
    const summary = summaryOf(buildBaselineSummary([UPPER_BOUND], settings));
    const entry = summary.ranking[0];
    expect(entry?.applianceId).toBe('upper-bound');
    expect(entry?.energyKwh).toBe(43_920_000);
    expect(entry?.estimatedCost).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEstimatedCost',
      limit: 'maxCostIdr',
      applianceId: 'upper-bound',
    });
    expect(summary.totalEstimatedCost).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxCostIdr',
    });
  });
  it('gives only the upper-bound Appliance an out-of-range cost; the small one stays a number', () => {
    const small: Appliance = {
      id: 'B',
      name: 'Small',
      category: 'Other',
      powerWatts: 100,
      hoursPerDay: 1,
      daysPerPeriod: 10,
      quantity: 1,
    };
    const summary = summaryOf(buildBaselineSummary([{ ...UPPER_BOUND, id: 'A' }, small], settings));
    const costA = summary.ranking.find((entry) => entry.applianceId === 'A')?.estimatedCost;
    const costB = summary.ranking.find((entry) => entry.applianceId === 'B')?.estimatedCost;
    expect(costA).toStrictEqual({
      kind: 'outOfRange',
      field: 'applianceEstimatedCost',
      limit: 'maxCostIdr',
      applianceId: 'A',
    });
    // 100 W × 1 h × 10 days / 1000 = 1 kWh at 100,000 Rp per kWh.
    expect(costB).toBe(100_000);
    expect(summary.totalEstimatedCost).toStrictEqual({
      kind: 'outOfRange',
      field: 'totalEstimatedCost',
      limit: 'maxCostIdr',
    });
  });
});
describe('37.11: Max_Energy_Kwh', () => {
  it('returns a number for a value equal to the limit and an Out_Of_Range_Result above it', () => {
    expect(guardEnergy(MAX_ENERGY_KWH, 'totalEnergyKwh')).toBe(MAX_ENERGY_KWH);
    expect(guardEnergy(MAX_ENERGY_KWH + 1, 'totalEnergyKwh')).toStrictEqual(
      outOfRange('totalEnergyKwh', 'maxEnergyKwh')
    );
  });

  it('applies the same rule to the negative limit and to non-finite values', () => {
    expect(guardEnergy(-MAX_ENERGY_KWH, 'totalEnergyKwh')).toBe(-MAX_ENERGY_KWH);
    expect(guardEnergy(-MAX_ENERGY_KWH - 1, 'totalEnergyKwh')).toStrictEqual(
      outOfRange('totalEnergyKwh', 'maxEnergyKwh')
    );
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(guardEnergy(value, 'totalEnergyKwh')).toStrictEqual(
        outOfRange('totalEnergyKwh', 'maxEnergyKwh')
      );
    }
  });

  it('keeps a total energy of exactly 1,000,000,000 kWh as a number', () => {
    const list = Array.from({ length: 100 }, (_, index) => tenMillionKwh(index));
    expect(calculateTotalEnergy(list, 100)).toEqual({ ok: true, value: MAX_ENERGY_KWH });
  });

  it('turns a total energy of 1,010,000,000 kWh into an Out_Of_Range_Result', () => {
    const list = Array.from({ length: 101 }, (_, index) => tenMillionKwh(index));
    expect(calculateTotalEnergy(list, 100)).toStrictEqual({
      ok: true,
      value: outOfRange('totalEnergyKwh', 'maxEnergyKwh'),
    });
    expect(calculateTotalCost(list, settingsFor(1500, 100))).toStrictEqual({
      ok: true,
      value: outOfRange('totalEstimatedCost', 'maxEnergyKwh'),
    });
  });
});

describe('37.11: Max_Cost_Idr', () => {
  it('returns a number for a value equal to the limit and an Out_Of_Range_Result above it', () => {
    expect(guardCost(MAX_COST_IDR, 'totalEstimatedCost')).toBe(MAX_COST_IDR);
    expect(guardCost(MAX_COST_IDR + 1, 'totalEstimatedCost')).toStrictEqual(
      outOfRange('totalEstimatedCost', 'maxCostIdr')
    );
  });

  it('applies the same rule to the negative limit and to non-finite values', () => {
    expect(guardCost(-MAX_COST_IDR, 'totalEstimatedCost')).toBe(-MAX_COST_IDR);
    expect(guardCost(-MAX_COST_IDR - 1, 'totalEstimatedCost')).toStrictEqual(
      outOfRange('totalEstimatedCost', 'maxCostIdr')
    );
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(guardCost(value, 'totalEstimatedCost')).toStrictEqual(
        outOfRange('totalEstimatedCost', 'maxCostIdr')
      );
    }
  });

  it('keeps a per-Appliance cost of exactly 1,000,000,000,000 Rp as a number', () => {
    expect(calculateCost(10_000_000, 100_000)).toEqual({ ok: true, value: MAX_COST_IDR });
  });

  it('turns a per-Appliance cost above the limit into an Out_Of_Range_Result', () => {
    expect(calculateCost(10_000_001, 100_000)).toStrictEqual({
      ok: true,
      value: outOfRange('applianceEstimatedCost', 'maxCostIdr'),
    });
  });

  it('keeps a total cost of exactly 1,000,000,000,000 Rp as a number', () => {
    expect(calculateTotalCost([tenMillionKwh(0)], settingsFor(100_000, 100))).toEqual({
      ok: true,
      value: MAX_COST_IDR,
    });
  });

  it('turns a total cost above the limit into an Out_Of_Range_Result while the energy stays a number', () => {
    const list = [tenMillionKwh(0)];
    expect(calculateTotalEnergy(list, 100)).toEqual({ ok: true, value: 10_000_000 });
    expect(calculateTotalCost(list, settingsFor(100_000.01, 100))).toStrictEqual({
      ok: true,
      value: outOfRange('totalEstimatedCost', 'maxCostIdr'),
    });
  });
});
