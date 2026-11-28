/**
 * Reference-case tests of the Energy_Calculator and the Cost_Calculator (Task 11.3; requirements
 * 29.1–29.5, 29.10, 29.13, 29.12, 11.1, 39.4; design §4.7).
 *
 * Calculator results pass within the absolute tolerances of the Requirement 29 preamble: 1e-9 kWh,
 * 1e-6 Rp, 1e-6 percentage points (`expectReferenceClose`). Scope of this file:
 * - 29.5: the numeric cost only. The display string "Rp207.900" belongs to Task 12.3.
 * - 29.10: the Baseline half (empty list: total energy 0, total cost 0). The comparison fields
 *   (differences, `null` percentages) belong to the Scenario engine tests of Task 13.2.
 * - 29.13: the Baseline input stays unmodified and recomputes to 138.6 kWh and 207,900.
 * - 29.6–29.9, 29.11 and 29.14 are Comparison_Calculator and Dashboard cases (Tasks 13.2, 12.3, 18.x).
 */
import { describe, expect, it } from 'vitest';
import {
  calculateApplianceEnergy,
  calculateCost,
  calculateTotalCost,
  calculateTotalEnergy,
} from '@/domain/calculations';
import type { Appliance } from '@/domain/models/appliance';
import type { CalcOutcome, GuardedNumber } from '@/domain/models/calculation';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { expectReferenceClose } from '../../support/tolerance';

/** The Req 29 preamble: Tariff 1500, IDR, billing period 30. */
const REFERENCE_SETTINGS = {
  tariffPerKwh: 1500,
  currency: 'IDR',
  billingPeriodDays: 30,
  isExampleTariff: true,
} as const;

const REFERENCE_BILLING_PERIOD_DAYS = 30;

/** The three Appliances of the reference Baseline, written out from Requirement 29. */
const AC: Appliance = {
  id: 'ref-ac',
  name: 'AC',
  category: 'Cooling',
  powerWatts: 500,
  hoursPerDay: 8,
  daysPerPeriod: 30,
  quantity: 1,
};
const LAPTOP: Appliance = {
  id: 'ref-laptop',
  name: 'Laptop',
  category: 'Computing',
  powerWatts: 65,
  hoursPerDay: 8,
  daysPerPeriod: 30,
  quantity: 1,
};
const LED_LAMP: Appliance = {
  id: 'ref-led-lamp',
  name: 'LED lamp',
  category: 'Lighting',
  powerWatts: 10,
  hoursPerDay: 10,
  daysPerPeriod: 30,
  quantity: 1,
};

function numberOf(outcome: CalcOutcome<GuardedNumber>): number {
  if (outcome.ok && typeof outcome.value === 'number') {
    return outcome.value;
  }
  return expect.fail(`expected a number outcome, got ${JSON.stringify(outcome)}`);
}

describe('Requirement 29 reference cases (calculators)', () => {
  const energyCases: readonly {
    readonly criterion: string;
    readonly name: string;
    readonly appliance: Appliance;
    readonly expectedKwh: number;
  }[] = [
    { criterion: '29.1', name: 'AC', appliance: AC, expectedKwh: 120 },
    { criterion: '29.2', name: 'Laptop', appliance: LAPTOP, expectedKwh: 15.6 },
    { criterion: '29.3', name: 'LED lamp', appliance: LED_LAMP, expectedKwh: 3 },
  ];

  it.each(energyCases)(
    '$criterion: the Energy_Calculator returns $expectedKwh kWh for $name',
    ({ appliance, expectedKwh }) => {
      const energy = numberOf(calculateApplianceEnergy(appliance, REFERENCE_BILLING_PERIOD_DAYS));
      expectReferenceClose(energy, expectedKwh, 'kwh');
    }
  );

  it('29.4: the three Appliances together give 138.6 kWh', () => {
    const total = numberOf(
      calculateTotalEnergy([AC, LAPTOP, LED_LAMP], REFERENCE_BILLING_PERIOD_DAYS)
    );
    expectReferenceClose(total, 138.6, 'kwh');
  });

  it('29.5 (numeric part): 138.6 kWh at a Tariff of 1500 costs 207,900', () => {
    expectReferenceClose(numberOf(calculateCost(138.6, 1500)), 207_900, 'rp');
    expectReferenceClose(
      numberOf(calculateTotalCost([AC, LAPTOP, LED_LAMP], REFERENCE_SETTINGS)),
      207_900,
      'rp'
    );
  });

  it('matches the Demo_Data of 26.3: 120, 15.6, 3 kWh, total 138.6 kWh and 207,900 Rp', () => {
    const [ac, laptop, ledLamp] = DEMO_DATA.appliances;
    expect(DEMO_DATA.settings).toEqual(REFERENCE_SETTINGS);
    expectReferenceClose(numberOf(calculateApplianceEnergy(ac, 30)), 120, 'kwh');
    expectReferenceClose(numberOf(calculateApplianceEnergy(laptop, 30)), 15.6, 'kwh');
    expectReferenceClose(numberOf(calculateApplianceEnergy(ledLamp, 30)), 3, 'kwh');
    expectReferenceClose(numberOf(calculateTotalEnergy(DEMO_DATA.appliances, 30)), 138.6, 'kwh');
    expectReferenceClose(
      numberOf(calculateTotalCost(DEMO_DATA.appliances, DEMO_DATA.settings)),
      207_900,
      'rp'
    );
  });

  it('returns the raw doubles of design §4.7 (nothing is rounded, 39.4)', () => {
    expect(numberOf(calculateApplianceEnergy(LAPTOP, 30))).toBe(15.6);
    expect(numberOf(calculateTotalEnergy([AC, LAPTOP, LED_LAMP], 30))).toBe(138.6);
    expect(numberOf(calculateCost(138.6, 1500))).toBe(207_900);
  });

  it('29.10 (Baseline half): an empty Baseline has total energy 0 and total cost 0', () => {
    expectReferenceClose(numberOf(calculateTotalEnergy([], 30)), 0, 'kwh');
    expectReferenceClose(numberOf(calculateTotalCost([], REFERENCE_SETTINGS)), 0, 'rp');
    expect(Object.is(numberOf(calculateTotalCost([], REFERENCE_SETTINGS)), 0)).toBe(true);
  });

  it('9.3 and 10.2: an empty list gives 0 energy and 0 cost for any tariff', () => {
    expect(calculateTotalEnergy([], 1)).toEqual({ ok: true, value: 0 });
    expect(calculateTotalCost([], { ...REFERENCE_SETTINGS, tariffPerKwh: 100_000 })).toEqual({
      ok: true,
      value: 0,
    });
  });

  it('29.13: calculating leaves the reference Baseline input unmodified', () => {
    const baseline: readonly Appliance[] = Object.freeze(
      [AC, LAPTOP, LED_LAMP].map((appliance) => Object.freeze({ ...appliance }))
    );
    const settings = Object.freeze({ ...REFERENCE_SETTINGS });

    numberOf(calculateTotalEnergy(baseline, 30));
    numberOf(calculateTotalCost(baseline, settings));

    // The same calculators run again on the same input and return the same values.
    expect(baseline[0]?.hoursPerDay).toBe(8);
    expect(baseline).toEqual([AC, LAPTOP, LED_LAMP]);
    expect(settings).toEqual(REFERENCE_SETTINGS);
    expectReferenceClose(numberOf(calculateTotalEnergy(baseline, 30)), 138.6, 'kwh');
    expectReferenceClose(numberOf(calculateTotalCost(baseline, settings)), 207_900, 'rp');
  });

  it('11.1 and 39.4: three Appliances of 2 W, 1 h/day, 2 days, quantity 1 give 0.004 kWh each and 0.012 kWh in total', () => {
    const small = (id: string): Appliance => ({
      id,
      name: id,
      category: 'Other',
      powerWatts: 2,
      hoursPerDay: 1,
      daysPerPeriod: 2,
      quantity: 1,
    });
    const list = [small('s-1'), small('s-2'), small('s-3')];
    for (const item of list) {
      expectReferenceClose(numberOf(calculateApplianceEnergy(item, 30)), 0.004, 'kwh');
    }
    // Not rounded to the display precision: each is 0.004, not 0.00; the total is 0.012, not 0.01.
    expect(numberOf(calculateApplianceEnergy(list[0], 30))).toBe(0.004);
    expectReferenceClose(numberOf(calculateTotalEnergy(list, 30)), 0.012, 'kwh');
    expect(numberOf(calculateTotalEnergy(list, 30))).not.toBe(0.01);
  });
});
