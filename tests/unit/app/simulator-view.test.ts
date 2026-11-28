/**
 * Tests of `selectSimulatorView` (Task 16.2; design §6.3, §6.3.1 OD-20, §13.4; requirements 15.12,
 * 16.10, 18.5; decision D-17).
 *
 * The view has three states. `invalidInputs` carries only Baseline totals, `unavailable` carries
 * only the calculation error, and `ready` carries a successful `ComparisonResult`. Saving is
 * allowed in `ready` only.
 */
import { describe, expect, it } from 'vitest';
import { selectSimulatorView } from '@/app/state/simulator-view';
import { compareScenario, compareScenarios } from '@/domain/calculations';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { PersistedData } from '@/domain/models/data-set';
import type { OverrideMap, WorkingScenario } from '@/domain/models/scenario';
import { stateOf } from './state-helpers';

const INVALID_INPUTS: WorkingScenario['invalidInputs'] = {
  'demo-ac': { hoursPerDay: { raw: 'abc', message: 'Enter a number.' } },
};

/** Field names that would show a simulated, difference, saved or percentage value (16.10). */
const SIMULATED_FIELD = /simulated|difference|saved|percentage/i;

const BROKEN_APPLIANCES: PersistedData = {
  ...DEMO_DATA,
  appliances: [{ ...DEMO_DATA.appliances[0]!, powerWatts: -1 }],
};
const BROKEN_SETTINGS: PersistedData = {
  ...DEMO_DATA,
  settings: { ...DEMO_DATA.settings, tariffPerKwh: -1 },
};
/** `hoursPerDay` above 24 fails override validation while the Baseline stays valid. */
const BAD_OVERRIDES: OverrideMap = { 'demo-ac': { hoursPerDay: 25 } };

function expectedBaseline(data: PersistedData = DEMO_DATA) {
  const outcome = compareScenarios(data.appliances, [], data.settings);
  if (!outcome.ok) throw new Error('fixture Baseline must be valid');
  return outcome.value.baseline;
}

describe('selectSimulatorView: ready (no invalid input, comparison succeeds)', () => {
  it('carries the successful ComparisonResult and allows saving', () => {
    const overrides: OverrideMap = {
      'demo-ac': { hoursPerDay: 4 },
      'demo-laptop': { isExcluded: true },
    };
    const view = selectSimulatorView(stateOf(DEMO_DATA, { overrides }));
    const outcome = compareScenario(DEMO_DATA.appliances, overrides, DEMO_DATA.settings);
    if (!outcome.ok) throw new Error('fixture comparison must succeed');
    expect(view).toStrictEqual({ kind: 'ready', comparison: outcome.value, canSave: true });
  });

  it('is ready for an empty Working_Scenario, with simulated equal to Baseline', () => {
    const view = selectSimulatorView(stateOf(DEMO_DATA));
    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') return;
    expect(view.canSave).toBe(true);
    expect(view.comparison.simulatedEnergyKwh).toBe(view.comparison.baselineEnergyKwh);
    expect(view.comparison.baselineEnergyKwh).toBeCloseTo(138.6, 9);
    expect(view.comparison.baselineEstimatedCost).toBeCloseTo(207_900, 6);
    expect(Object.keys(view).sort()).toEqual(['canSave', 'comparison', 'kind']);
  });

  it('treats an appliance entry without any field as no invalid input', () => {
    const view = selectSimulatorView(stateOf(DEMO_DATA, { invalidInputs: { 'demo-ac': {} } }));
    expect(view.kind).toBe('ready');
  });
});

describe('selectSimulatorView: invalidInputs (invalid input, Baseline computable)', () => {
  it('carries only the Baseline totals and forbids saving', () => {
    const view = selectSimulatorView(stateOf(DEMO_DATA, { invalidInputs: INVALID_INPUTS }));
    expect(view).toStrictEqual({
      kind: 'invalidInputs',
      baseline: expectedBaseline(),
      canSave: false,
    });
    expect(Object.keys(view).sort()).toEqual(['baseline', 'canSave', 'kind']);
    if (view.kind !== 'invalidInputs') return;
    expect(Object.keys(view.baseline).sort()).toEqual([
      'baselineEnergyKwh',
      'baselineEstimatedCost',
    ]);
    expect(JSON.stringify(view)).not.toMatch(SIMULATED_FIELD);
  });

  it('ignores valid overrides, so no stale simulated value can be shown', () => {
    const overrides: OverrideMap = { 'demo-ac': { hoursPerDay: 1 } };
    const withOverrides = selectSimulatorView(
      stateOf(DEMO_DATA, { overrides, invalidInputs: INVALID_INPUTS })
    );
    const without = selectSimulatorView(stateOf(DEMO_DATA, { invalidInputs: INVALID_INPUTS }));
    expect(withOverrides).toStrictEqual(without);
  });

  it('still reports invalidInputs when the valid overrides would fail the comparison', () => {
    const view = selectSimulatorView(
      stateOf(DEMO_DATA, { overrides: BAD_OVERRIDES, invalidInputs: INVALID_INPUTS })
    );
    expect(view.kind).toBe('invalidInputs');
    expect(view.canSave).toBe(false);
  });
});

describe('selectSimulatorView: unavailable (a calculation failed)', () => {
  it('Baseline fails with invalid input present: error only', () => {
    for (const data of [BROKEN_APPLIANCES, BROKEN_SETTINGS]) {
      const view = selectSimulatorView(stateOf(data, { invalidInputs: INVALID_INPUTS }));
      const outcome = compareScenarios(data.appliances, [], data.settings);
      if (outcome.ok) throw new Error('fixture Baseline must fail');
      expect(view).toStrictEqual({ kind: 'unavailable', error: outcome.error, canSave: false });
    }
  });

  it('Baseline fails without invalid input: error only', () => {
    const view = selectSimulatorView(stateOf(BROKEN_SETTINGS));
    expect(view.kind).toBe('unavailable');
    if (view.kind !== 'unavailable') return;
    expect(view.error.kind).toBe('invalidSettings');
    expect(view.canSave).toBe(false);
    const appliances = selectSimulatorView(stateOf(BROKEN_APPLIANCES));
    expect(appliances.kind === 'unavailable' && appliances.error.kind).toBe('invalidAppliances');
  });

  it('comparison fails with a valid Baseline and no invalid input', () => {
    const view = selectSimulatorView(stateOf(DEMO_DATA, { overrides: BAD_OVERRIDES }));
    const outcome = compareScenario(DEMO_DATA.appliances, BAD_OVERRIDES, DEMO_DATA.settings);
    if (outcome.ok) throw new Error('fixture comparison must fail');
    expect(outcome.error.kind).toBe('invalidOverrides');
    expect(view).toStrictEqual({ kind: 'unavailable', error: outcome.error, canSave: false });
  });

  it('carries no simulated, difference, saved or percentage field', () => {
    const views = [
      selectSimulatorView(stateOf(BROKEN_APPLIANCES, { invalidInputs: INVALID_INPUTS })),
      selectSimulatorView(stateOf(DEMO_DATA, { overrides: BAD_OVERRIDES })),
    ];
    for (const view of views) {
      expect(Object.keys(view).sort()).toEqual(['canSave', 'error', 'kind']);
      expect(Object.keys(view).some((key) => SIMULATED_FIELD.test(key))).toBe(false);
    }
  });
});

describe('selectSimulatorView: canSave', () => {
  it('is true only in ready', () => {
    const views = [
      selectSimulatorView(stateOf(DEMO_DATA)),
      selectSimulatorView(stateOf(DEMO_DATA, { invalidInputs: INVALID_INPUTS })),
      selectSimulatorView(stateOf(BROKEN_SETTINGS)),
      selectSimulatorView(stateOf(BROKEN_SETTINGS, { invalidInputs: INVALID_INPUTS })),
      selectSimulatorView(stateOf(DEMO_DATA, { overrides: BAD_OVERRIDES })),
    ];
    expect(views.map((view) => [view.kind, view.canSave])).toEqual([
      ['ready', true],
      ['invalidInputs', false],
      ['unavailable', false],
      ['unavailable', false],
      ['unavailable', false],
    ]);
  });
});
