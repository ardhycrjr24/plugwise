/**
 * Service hooks (Task 16.3; design §5.6, §6.3, §6.4; requirements 1.4, 1.8, 1.9, 2.2, 3.1, 3.3,
 * 4.1, 4.6, 7.3, 7.7, 7.10, 7.12, 7.13, 8.5, 15.3, 15.5, 15.6, 15.8, 15.12, 15.13, 15.16, 17.1,
 * 17.3, 17.4, 17.9, 17.13). They run in the real provider and reducer, with injected ids and clock.
 */
import * as fc from 'fast-check';
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  APPLIANCE_LIMIT_MESSAGE,
  COMPARISON_UNAVAILABLE_MESSAGE,
  FIX_INPUTS_BEFORE_SAVING_MESSAGE,
  SCENARIO_LIMIT_MESSAGE,
  useAppliances,
  useApplianceService,
  useScenarios,
  useScenarioService,
  useSettings,
  useSettingsService,
  useSimulatorService,
  useWorkingScenario,
  type ServiceDeps,
} from '@/app/hooks';
import type { Appliance } from '@/domain/models/appliance';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { MAX_APPLIANCES, MAX_SCENARIOS } from '@/domain/models/limits';
import type { Scenario } from '@/domain/models/scenario';
import type { ElectricitySettings } from '@/domain/models/settings';
import { PROPERTY_NUM_RUNS, arbSettings, arbTariff } from '../support/arbitraries';
import { FIXED_NOW, fixedClock, renderInApp, sequentialIds } from '../support/app-harness';
import { deepFreeze } from '../unit/app/state-helpers';

const AC = DEMO_DATA.appliances[0] as Appliance;

const VALID_DRAFT = {
  name: 'Fan',
  category: 'Cooling',
  powerWatts: '40',
  hoursPerDay: '5',
  daysPerPeriod: '30',
  quantity: '1',
  description: '',
};
const SETTINGS_DRAFT = { tariffPerKwh: '1500', currency: 'IDR', billingPeriodDays: '30' };

function scenarioOf(id: string, applianceOverrides: Scenario['applianceOverrides'] = {}): Scenario {
  return {
    id,
    name: `Scenario ${id}`,
    description: 'notes',
    applianceOverrides,
    createdAt: '2025-01-01T00:00:00.000Z',
  };
}

function withScenarios(scenarios: readonly Scenario[]): PersistedData {
  return { ...DEMO_DATA, scenarios };
}

/** Everything the services touch, plus the services themselves. */
function useAll(deps: ServiceDeps) {
  return {
    appliances: useAppliances(),
    settings: useSettings(),
    scenarios: useScenarios(),
    working: useWorkingScenario(),
    applianceService: useApplianceService(deps),
    settingsService: useSettingsService(),
    simulatorService: useSimulatorService(deps),
    scenarioService: useScenarioService(deps),
  };
}

function setup(options: Parameters<typeof renderInApp>[1] = {}, deps?: ServiceDeps) {
  const resolved: ServiceDeps = deps ?? { newId: sequentialIds('new'), now: fixedClock };
  const rendered = renderInApp(() => useAll(resolved), options);
  const state = () => rendered.result.current;
  return { ...rendered, state };
}

type Setup = ReturnType<typeof setup>;

function last<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

/** Asserts that no slice changed identity, which means no state change at all. */
function expectUnchanged(h: Setup, run: () => void): void {
  const before = h.state();
  act(run);
  const after = h.state();
  expect(after.appliances).toBe(before.appliances);
  expect(after.settings).toBe(before.settings);
  expect(after.scenarios).toBe(before.scenarios);
  expect(after.working).toBe(before.working);
}

describe('useApplianceService', () => {
  it('adds a valid Appliance with the injected id and clears the demo flag (1.4)', () => {
    const h = setup();
    let result: unknown;
    act(() => {
      result = h.state().applianceService.addAppliance(VALID_DRAFT);
    });
    expect(result).toEqual({ ok: true });
    const added = last(h.state().appliances);
    expect(added).toMatchObject({ id: 'new-1', name: 'Fan', category: 'Cooling', powerWatts: 40 });
    expect(h.state().appliances).toHaveLength(4);
    expect(h.state().appliances.slice(0, 3)).toEqual(DEMO_DATA.appliances);
  });

  it('skips ids that are already taken (1.4)', () => {
    const queue = ['demo-ac', 'demo-ac', 'fresh'];
    const h = setup({}, { newId: () => queue.shift() ?? 'unreachable', now: fixedClock });
    act(() => {
      h.state().applianceService.addAppliance(VALID_DRAFT);
    });
    expect(last(h.state().appliances)?.id).toBe('fresh');
  });

  it('reports validation errors and leaves the state unchanged (1.7, 6.12)', () => {
    const h = setup();
    let result: unknown;
    expectUnchanged(h, () => {
      result = h
        .state()
        .applianceService.addAppliance({ ...VALID_DRAFT, name: '  ', powerWatts: '0' });
    });
    expect(result).toMatchObject({ ok: false, reason: 'validation' });
    expect(Object.keys((result as { errors: object }).errors).sort()).toEqual([
      'name',
      'powerWatts',
    ]);
  });

  it('validates days per period against the stored billing period', () => {
    const h = setup();
    let result: unknown;
    expectUnchanged(h, () => {
      result = h.state().applianceService.addAppliance({ ...VALID_DRAFT, daysPerPeriod: '31' });
    });
    expect(result).toMatchObject({ ok: false, reason: 'validation' });
  });

  it('rejects adding the 201st Appliance with the limit message (1.9)', () => {
    const full: PersistedData = {
      ...DEMO_DATA,
      appliances: Array.from({ length: MAX_APPLIANCES }, (_, index) => ({
        ...AC,
        id: `a${index}`,
      })),
    };
    const h = setup({ data: full });
    let result: unknown;
    expectUnchanged(h, () => {
      result = h.state().applianceService.addAppliance(VALID_DRAFT);
    });
    expect(result).toEqual({ ok: false, reason: 'limit', message: APPLIANCE_LIMIT_MESSAGE });
    expect(APPLIANCE_LIMIT_MESSAGE).toContain('200');
  });

  it('ignores a repeated submit made before the first result is rendered (1.8), then accepts a new one', () => {
    const h = setup();
    const results: unknown[] = [];
    act(() => {
      const { addAppliance } = h.state().applianceService;
      results.push(addAppliance(VALID_DRAFT), addAppliance(VALID_DRAFT));
    });
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(h.state().appliances).toHaveLength(4);
    act(() => {
      h.state().applianceService.addAppliance({ ...VALID_DRAFT, name: 'Fan 2' });
    });
    expect(h.state().appliances).toHaveLength(5);
  });

  it('does not block the next submit after a validation failure', () => {
    const h = setup();
    act(() => {
      const { addAppliance } = h.state().applianceService;
      expect(addAppliance({ ...VALID_DRAFT, name: '' })).toMatchObject({ ok: false });
      expect(addAppliance(VALID_DRAFT)).toEqual({ ok: true });
    });
    expect(h.state().appliances).toHaveLength(4);
  });

  it('updates all seven fields, keeping id and position (2.2)', () => {
    const h = setup();
    let result: unknown;
    act(() => {
      result = h.state().applianceService.updateAppliance('demo-laptop', {
        ...VALID_DRAFT,
        description: 'desk',
      });
    });
    expect(result).toEqual({ ok: true });
    expect(h.state().appliances[1]).toEqual({
      id: 'demo-laptop',
      name: 'Fan',
      category: 'Cooling',
      powerWatts: 40,
      hoursPerDay: 5,
      daysPerPeriod: 30,
      quantity: 1,
      description: 'desk',
    });
    expect(h.state().appliances.map((appliance) => appliance.id)).toEqual([
      'demo-ac',
      'demo-laptop',
      'demo-led-lamp',
    ]);
  });

  it('update: unknown id is notFound and an invalid draft changes nothing (2.5)', () => {
    const h = setup();
    let missing: unknown;
    let invalid: unknown;
    expectUnchanged(h, () => {
      missing = h.state().applianceService.updateAppliance('nope', VALID_DRAFT);
      invalid = h
        .state()
        .applianceService.updateAppliance('demo-ac', { ...VALID_DRAFT, quantity: '0' });
    });
    expect(missing).toEqual({ ok: false, reason: 'notFound' });
    expect(invalid).toMatchObject({ ok: false, reason: 'validation' });
  });

  it('duplicates right after the source with a new id and a "(copy)" name (4.1, 4.2)', () => {
    const h = setup();
    let result: unknown;
    act(() => {
      result = h.state().applianceService.duplicateAppliance('demo-ac');
    });
    expect(result).toEqual({ ok: true });
    expect(h.state().appliances.map((appliance) => appliance.id)).toEqual([
      'demo-ac',
      'new-1',
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(h.state().appliances[1]).toEqual({ ...AC, id: 'new-1', name: 'AC (copy)' });
  });

  it('duplicate: unknown id is notFound, the 201st is a limit error, a repeat adds one copy', () => {
    const h = setup();
    let missing: unknown;
    expectUnchanged(h, () => {
      missing = h.state().applianceService.duplicateAppliance('nope');
    });
    expect(missing).toEqual({ ok: false, reason: 'notFound' });

    act(() => {
      const { duplicateAppliance } = h.state().applianceService;
      duplicateAppliance('demo-ac');
      duplicateAppliance('demo-ac');
    });
    expect(h.state().appliances).toHaveLength(4);

    const full = setup({
      data: {
        ...DEMO_DATA,
        appliances: Array.from({ length: MAX_APPLIANCES }, (_, index) => ({
          ...AC,
          id: `a${index}`,
        })),
      },
    });
    let limit: unknown;
    expectUnchanged(full, () => {
      limit = full.state().applianceService.duplicateAppliance('a0');
    });
    expect(limit).toEqual({ ok: false, reason: 'limit', message: APPLIANCE_LIMIT_MESSAGE });
  });

  it('deletes with the cascade and counts referencing Scenarios (3.1, 3.3)', () => {
    const data = withScenarios([
      scenarioOf('s1', { 'demo-ac': { hoursPerDay: 4 }, 'demo-laptop': { quantity: 2 } }),
      scenarioOf('s2', { 'demo-ac': { isExcluded: true } }),
      scenarioOf('s3'),
    ]);
    const h = setup({ data, working: { overrides: { 'demo-ac': { hoursPerDay: 1 } } } });
    expect(h.state().applianceService.countScenariosReferencing('demo-ac')).toBe(2);
    expect(h.state().applianceService.countScenariosReferencing('demo-laptop')).toBe(1);
    expect(h.state().applianceService.countScenariosReferencing('demo-led-lamp')).toBe(0);
    expect(h.state().applianceService.countScenariosReferencing('__proto__')).toBe(0);

    act(() => {
      h.state().applianceService.deleteAppliance('demo-ac');
    });
    expect(h.state().appliances.map((appliance) => appliance.id)).toEqual([
      'demo-laptop',
      'demo-led-lamp',
    ]);
    expect(h.state().scenarios.map((scenario) => scenario.applianceOverrides)).toEqual([
      { 'demo-laptop': { quantity: 2 } },
      {},
      {},
    ]);
    expect(h.state().working.overrides).toEqual({});
    expect(h.state().applianceService.countScenariosReferencing('demo-ac')).toBe(0);
  });
});

describe('useSettingsService', () => {
  it('saves valid settings (7.3) and reports validation errors without changing state (8.6)', () => {
    const h = setup();
    let ok: unknown;
    act(() => {
      ok = h.state().settingsService.saveSettings({ ...SETTINGS_DRAFT, tariffPerKwh: '1.444,5' });
    });
    expect(ok).toMatchObject({ ok: false, reason: 'validation' });

    act(() => {
      ok = h.state().settingsService.saveSettings({
        ...SETTINGS_DRAFT,
        tariffPerKwh: '2000,5',
        billingPeriodDays: '31',
      });
    });
    expect(ok).toEqual({ ok: true });
    expect(h.state().settings).toEqual({
      tariffPerKwh: 2000.5,
      currency: 'IDR',
      billingPeriodDays: 31,
      isExampleTariff: false,
    });

    let invalid: unknown;
    expectUnchanged(h, () => {
      invalid = h.state().settingsService.saveSettings({
        tariffPerKwh: '',
        currency: 'USD',
        billingPeriodDays: '0',
      });
    });
    expect(Object.keys((invalid as { errors: object }).errors).sort()).toEqual([
      'billingPeriodDays',
      'currency',
      'tariffPerKwh',
    ]);
  });

  it('keeps the example flag for an equal tariff and clears it for a different one (7.7, 7.12)', () => {
    const h = setup();
    act(() => {
      h.state().settingsService.saveSettings({
        ...SETTINGS_DRAFT,
        tariffPerKwh: '1500,00',
        billingPeriodDays: '31',
      });
    });
    expect(h.state().settings).toMatchObject({
      tariffPerKwh: 1500,
      billingPeriodDays: 31,
      isExampleTariff: true,
    });
    act(() => {
      h.state().settingsService.saveSettings({ ...SETTINGS_DRAFT, tariffPerKwh: '1501' });
    });
    expect(h.state().settings.isExampleTariff).toBe(false);
    act(() => {
      h.state().settingsService.saveSettings({ ...SETTINGS_DRAFT, tariffPerKwh: '1500' });
    });
    expect(h.state().settings.isExampleTariff).toBe(false);
  });

  it('confirming the tariff changes only the flag (7.13)', () => {
    const h = setup();
    act(() => {
      h.state().settingsService.confirmExampleTariff();
    });
    expect(h.state().settings).toEqual({ ...DEMO_DATA.settings, isExampleTariff: false });
  });

  it('blocks a billing period below an Appliance and names it (8.5)', () => {
    const h = setup();
    let result: unknown;
    expectUnchanged(h, () => {
      result = h
        .state()
        .settingsService.saveSettings({ ...SETTINGS_DRAFT, billingPeriodDays: '28' });
    });
    expect(result).toMatchObject({ ok: false, reason: 'billingPeriodTooShort' });
    const affected = (
      result as { affected: { appliances: { name: string }[]; scenarios: unknown[] } }
    ).affected;
    expect(affected.appliances.map((appliance) => appliance.name)).toEqual([
      'AC',
      'Laptop',
      'LED lamp',
    ]);
    expect(affected.scenarios).toEqual([]);
  });

  it('blocks a billing period below a saved Override and names the Scenario (8.5)', () => {
    const data: PersistedData = {
      ...DEMO_DATA,
      appliances: [{ ...AC, daysPerPeriod: 10 }],
      scenarios: [scenarioOf('s1', { 'demo-ac': { daysPerPeriod: 20 } })],
    };
    const h = setup({ data });
    let result: unknown;
    expectUnchanged(h, () => {
      result = h
        .state()
        .settingsService.saveSettings({ ...SETTINGS_DRAFT, billingPeriodDays: '15' });
    });
    expect(result).toMatchObject({
      ok: false,
      reason: 'billingPeriodTooShort',
      affected: {
        appliances: [],
        scenarios: [{ id: 's1', name: 'Scenario s1', applianceIds: ['demo-ac'] }],
      },
    });
  });

  it('a billing period change never alters Appliances, Scenarios or the Working_Scenario (7.10)', () => {
    const data = withScenarios([scenarioOf('s1', { 'demo-ac': { daysPerPeriod: 25 } })]);
    const h = setup({ data, working: { overrides: { 'demo-ac': { quantity: 2 } } } });
    expectUnchanged(h, () => {});
    const before = h.state();
    act(() => {
      expect(
        h.state().settingsService.saveSettings({ ...SETTINGS_DRAFT, billingPeriodDays: '60' })
      ).toEqual({ ok: true });
    });
    expect(h.state().settings.billingPeriodDays).toBe(60);
    expect(h.state().appliances).toBe(before.appliances);
    expect(h.state().scenarios).toBe(before.scenarios);
    expect(h.state().working).toBe(before.working);
  });

  describe('Property 17 through the service (closes the formula gap of app-reducer.test.ts)', () => {
    // Feature: plugwise, Property 17 (service level): the flag is computed by the service, not repeated.
    // **Validates: Requirements 7.7, 7.12, 7.13**
    it('stores stored.isExampleTariff && parsed tariff equals stored tariff, whatever the billing period', () => {
      let runs = 0;
      fc.assert(
        fc.property(
          arbSettings,
          fc.boolean(),
          arbTariff,
          fc.integer({ min: 1, max: 366 }),
          (stored: ElectricitySettings, sameTariff, otherTariff, newDays) => {
            runs += 1;
            const data: PersistedData = {
              appliances: [],
              settings: stored,
              scenarios: [],
              isDemoData: false,
            };
            const h = setup({ data });
            const tariff = sameTariff ? stored.tariffPerKwh : otherTariff;
            let result: unknown;
            act(() => {
              result = h.state().settingsService.saveSettings({
                tariffPerKwh: String(tariff),
                currency: 'IDR',
                billingPeriodDays: String(newDays),
              });
            });
            expect(result).toEqual({ ok: true });
            expect(h.state().settings).toEqual({
              tariffPerKwh: tariff,
              currency: 'IDR',
              billingPeriodDays: newDays,
              isExampleTariff: stored.isExampleTariff && tariff === stored.tariffPerKwh,
            });
            act(() => {
              h.state().settingsService.confirmExampleTariff();
            });
            expect(h.state().settings.isExampleTariff).toBe(false);
            expect(h.state().settings.tariffPerKwh).toBe(tariff);
            h.unmount();
          }
        ),
        { numRuns: PROPERTY_NUM_RUNS }
      );
      expect(runs).toBeGreaterThanOrEqual(100);
    });
  });
});

describe('useSimulatorService', () => {
  it('invalid input updates invalidInputs only and keeps the entered text (15.6)', () => {
    const h = setup({ working: { overrides: { 'demo-ac': { quantity: 2 } } } });
    const before = h.state();
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '25');
    });
    expect(h.state().working.overrides).toBe(before.working.overrides);
    expect(h.state().working.invalidInputs).toEqual({
      'demo-ac': { hoursPerDay: { raw: '25', message: expect.stringContaining('Hours per day') } },
    });
    expect(h.state().appliances).toBe(before.appliances);
    expect(h.state().settings).toBe(before.settings);
  });

  it('valid input sets only that field, keeps other fields, and clears its invalid entry (15.3)', () => {
    const h = setup();
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-ac', 'quantity', '2');
      h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', 'abc');
    });
    expect(h.state().working.overrides).toEqual({ 'demo-ac': { quantity: 2 } });
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '4,5');
    });
    expect(h.state().working.overrides).toEqual({ 'demo-ac': { quantity: 2, hoursPerDay: 4.5 } });
    expect(h.state().working.invalidInputs).toEqual({});
  });

  it('entering the Baseline value removes the Override (A-27)', () => {
    const h = setup();
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '4');
    });
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '8');
    });
    expect(h.state().working.overrides).toEqual({});
  });

  it('ignores input for an unknown Appliance', () => {
    const h = setup();
    expectUnchanged(h, () => {
      h.state().simulatorService.setOverrideInput('nope', 'hoursPerDay', '4');
    });
  });

  it('validates days per period against the billing period (15.6)', () => {
    const h = setup();
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-ac', 'daysPerPeriod', '31');
    });
    expect(h.state().working.overrides).toEqual({});
    expect(h.state().working.invalidInputs['demo-ac']?.daysPerPeriod?.raw).toBe('31');
  });

  it('setIncluded toggles isExcluded (15.10) and reset clears the edits but keeps the link (15.7)', () => {
    const data = withScenarios([scenarioOf('s1', { 'demo-ac': { quantity: 3 } })]);
    const h = setup({ data });
    act(() => {
      h.state().scenarioService.openInSimulator('s1');
    });
    act(() => {
      h.state().simulatorService.setIncluded('demo-laptop', false);
      h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', 'x');
    });
    expect(h.state().working.overrides).toEqual({
      'demo-ac': { quantity: 3 },
      'demo-laptop': { isExcluded: true },
    });
    act(() => {
      h.state().simulatorService.setIncluded('demo-laptop', true);
    });
    expect(h.state().working.overrides).toEqual({ 'demo-ac': { quantity: 3 } });
    const counter = h.state().working.resetCounter;
    act(() => {
      h.state().simulatorService.resetSimulation();
    });
    expect(h.state().working).toMatchObject({
      sourceScenarioId: 's1',
      overrides: {},
      invalidInputs: {},
      resetCounter: counter + 1,
    });
  });

  describe('saveAsNewScenario', () => {
    it('creates a Scenario with a copy of the Overrides, the injected id and time, and links it (15.8)', () => {
      const h = setup();
      act(() => {
        h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '4');
      });
      const baseline = h.state().appliances;
      let result: unknown;
      act(() => {
        result = h
          .state()
          .simulatorService.saveAsNewScenario({ name: '  Less AC  ', description: ' d ' });
      });
      expect(result).toEqual({ ok: true });
      const saved = h.state().scenarios[0] as Scenario;
      expect(saved).toEqual({
        id: 'new-1',
        name: 'Less AC',
        description: 'd',
        applianceOverrides: { 'demo-ac': { hoursPerDay: 4 } },
        createdAt: FIXED_NOW,
      });
      expect(saved.applianceOverrides).not.toBe(h.state().working.overrides);
      expect(saved.applianceOverrides['demo-ac']).not.toBe(h.state().working.overrides['demo-ac']);
      expect(h.state().working.sourceScenarioId).toBe('new-1');
      expect(h.state().appliances).toBe(baseline);

      act(() => {
        h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '2');
      });
      expect(h.state().scenarios[0]?.applianceOverrides).toEqual({ 'demo-ac': { hoursPerDay: 4 } });
    });

    it('is refused while any input is invalid, with the fix-inputs text (15.12)', () => {
      const h = setup();
      act(() => {
        h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', 'x');
      });
      let result: unknown;
      expectUnchanged(h, () => {
        result = h.state().simulatorService.saveAsNewScenario({ name: 'Plan', description: '' });
      });
      expect(result).toEqual({
        ok: false,
        reason: 'validation',
        errors: { simulator: FIX_INPUTS_BEFORE_SAVING_MESSAGE },
      });
    });

    it('is refused when the comparison is unavailable', () => {
      const broken: PersistedData = { ...DEMO_DATA, appliances: [{ ...AC, powerWatts: 0 }] };
      const h = setup({ data: broken });
      let result: unknown;
      expectUnchanged(h, () => {
        result = h.state().simulatorService.saveAsNewScenario({ name: 'Plan', description: '' });
      });
      expect(result).toEqual({
        ok: false,
        reason: 'validation',
        errors: { simulator: COMPARISON_UNAVAILABLE_MESSAGE },
      });
    });

    it('reports a name error and keeps the Working_Scenario (15.13)', () => {
      const h = setup();
      act(() => {
        h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '4');
      });
      let result: unknown;
      expectUnchanged(h, () => {
        result = h.state().simulatorService.saveAsNewScenario({ name: ' ', description: '' });
      });
      expect(result).toMatchObject({ ok: false, reason: 'validation' });
      expect(Object.keys((result as { errors: object }).errors)).toEqual(['name']);
    });

    it('rejects the 51st Scenario with the limit message (17.13)', () => {
      const scenarios = Array.from({ length: MAX_SCENARIOS }, (_, index) =>
        scenarioOf(`s${index}`)
      );
      const h = setup({ data: withScenarios(scenarios) });
      let result: unknown;
      expectUnchanged(h, () => {
        result = h.state().simulatorService.saveAsNewScenario({ name: 'Plan', description: '' });
      });
      expect(result).toEqual({ ok: false, reason: 'limit', message: SCENARIO_LIMIT_MESSAGE });
    });

    it('creates one Scenario when submitted twice before rendering (double submit)', () => {
      const h = setup();
      act(() => {
        const { saveAsNewScenario } = h.state().simulatorService;
        expect(saveAsNewScenario({ name: 'Plan', description: '' })).toEqual({ ok: true });
        expect(saveAsNewScenario({ name: 'Plan', description: '' })).toEqual({ ok: true });
      });
      expect(h.state().scenarios).toHaveLength(1);
    });
  });

  describe('updateLinkedScenario', () => {
    const data = withScenarios([
      scenarioOf('s1', { 'demo-ac': { hoursPerDay: 4 } }),
      scenarioOf('s2', { 'demo-laptop': { quantity: 2 } }),
    ]);

    it("replaces only the linked Scenario's Overrides (15.16, 17.3)", () => {
      const h = setup({ data });
      act(() => {
        h.state().scenarioService.openInSimulator('s1');
      });
      act(() => {
        h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '2');
        h.state().simulatorService.setIncluded('demo-led-lamp', false);
      });
      const otherScenario = h.state().scenarios[1];
      let result: unknown;
      act(() => {
        result = h.state().simulatorService.updateLinkedScenario();
      });
      expect(result).toEqual({ ok: true });
      expect(h.state().scenarios[0]).toEqual({
        ...scenarioOf('s1'),
        applianceOverrides: {
          'demo-ac': { hoursPerDay: 2 },
          'demo-led-lamp': { isExcluded: true },
        },
      });
      expect(h.state().scenarios[1]).toBe(otherScenario);
    });

    it('is notFound when nothing is linked or the linked Scenario no longer exists', () => {
      const h = setup({ data });
      let result: unknown;
      expectUnchanged(h, () => {
        result = h.state().simulatorService.updateLinkedScenario();
      });
      expect(result).toEqual({ ok: false, reason: 'notFound' });

      act(() => {
        h.state().scenarioService.openInSimulator('s1');
      });
      act(() => {
        h.state().scenarioService.deleteScenario('s1');
      });
      expectUnchanged(h, () => {
        result = h.state().simulatorService.updateLinkedScenario();
      });
      expect(result).toEqual({ ok: false, reason: 'notFound' });
    });

    it('is refused while an input is invalid and leaves the Scenario unchanged (17.10)', () => {
      const h = setup({ data });
      act(() => {
        h.state().scenarioService.openInSimulator('s1');
      });
      act(() => {
        h.state().simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '99');
      });
      let result: unknown;
      expectUnchanged(h, () => {
        result = h.state().simulatorService.updateLinkedScenario();
      });
      expect(result).toEqual({
        ok: false,
        reason: 'validation',
        errors: { simulator: FIX_INPUTS_BEFORE_SAVING_MESSAGE },
      });
    });
  });
});

describe('useScenarioService', () => {
  it('creates a Scenario without Overrides, with the injected id and time (17.1)', () => {
    const h = setup();
    let result: unknown;
    act(() => {
      result = h.state().scenarioService.createScenario({ name: ' Summer ', description: '' });
    });
    expect(result).toEqual({ ok: true });
    expect(h.state().scenarios).toEqual([
      {
        id: 'new-1',
        name: 'Summer',
        description: '',
        applianceOverrides: {},
        createdAt: FIXED_NOW,
      },
    ]);
  });

  it('skips taken Scenario ids', () => {
    const queue = ['s1', 'fresh'];
    const h = setup(
      { data: withScenarios([scenarioOf('s1')]) },
      { newId: () => queue.shift() ?? 'unreachable', now: fixedClock }
    );
    act(() => {
      h.state().scenarioService.createScenario({ name: 'Plan', description: '' });
    });
    expect(h.state().scenarios.map((scenario) => scenario.id)).toEqual(['s1', 'fresh']);
  });

  it('reports validation errors and creates nothing (17.2, 17.9)', () => {
    const h = setup();
    let result: unknown;
    expectUnchanged(h, () => {
      result = h.state().scenarioService.createScenario({ name: '', description: 'x'.repeat(501) });
    });
    expect(result).toMatchObject({ ok: false, reason: 'validation' });
    expect(Object.keys((result as { errors: object }).errors).sort()).toEqual([
      'description',
      'name',
    ]);
  });

  it('rejects the 51st Scenario with the limit message (17.13)', () => {
    const scenarios = Array.from({ length: MAX_SCENARIOS }, (_, index) => scenarioOf(`s${index}`));
    const h = setup({ data: withScenarios(scenarios) });
    let result: unknown;
    expectUnchanged(h, () => {
      result = h.state().scenarioService.createScenario({ name: 'Plan', description: '' });
    });
    expect(result).toEqual({ ok: false, reason: 'limit', message: SCENARIO_LIMIT_MESSAGE });
    expect(SCENARIO_LIMIT_MESSAGE).toContain('50');
  });

  it('creates one Scenario when submitted twice before rendering, then accepts a new submit', () => {
    const h = setup();
    act(() => {
      const { createScenario } = h.state().scenarioService;
      createScenario({ name: 'Plan', description: '' });
      createScenario({ name: 'Plan', description: '' });
    });
    expect(h.state().scenarios).toHaveLength(1);
    act(() => {
      h.state().scenarioService.createScenario({ name: 'Plan B', description: '' });
    });
    expect(h.state().scenarios).toHaveLength(2);
  });

  it('renames only the name (17.4) and reports notFound and validation errors (17.9)', () => {
    const data = withScenarios([scenarioOf('s1', { 'demo-ac': { quantity: 2 } })]);
    const h = setup({ data });
    act(() => {
      expect(h.state().scenarioService.renameScenario('s1', '  Winter ')).toEqual({ ok: true });
    });
    expect(h.state().scenarios[0]).toEqual({ ...data.scenarios[0], name: 'Winter' });

    let result: unknown;
    expectUnchanged(h, () => {
      result = h.state().scenarioService.renameScenario('s1', '   ');
    });
    expect(result).toMatchObject({ ok: false, reason: 'validation' });
    expect(Object.keys((result as { errors: object }).errors)).toEqual(['name']);
    expectUnchanged(h, () => {
      result = h.state().scenarioService.renameScenario('nope', 'Name');
    });
    expect(result).toEqual({ ok: false, reason: 'notFound' });
  });

  it('deletes a Scenario (17.6) and ignores an unknown id', () => {
    const h = setup({ data: withScenarios([scenarioOf('s1'), scenarioOf('s2')]) });
    act(() => {
      h.state().scenarioService.deleteScenario('s1');
    });
    expect(h.state().scenarios.map((scenario) => scenario.id)).toEqual(['s2']);
    expectUnchanged(h, () => {
      h.state().scenarioService.deleteScenario('nope');
    });
  });

  it('opens a Scenario in the Simulator with a link and empty invalid inputs (15.9, 15.17)', () => {
    const data = withScenarios([scenarioOf('s1', { 'demo-ac': { hoursPerDay: 4 } })]);
    const h = setup({ data });
    act(() => {
      h.state().simulatorService.setOverrideInput('demo-laptop', 'hoursPerDay', 'x');
    });
    act(() => {
      h.state().scenarioService.openInSimulator('s1');
    });
    expect(h.state().working).toMatchObject({
      sourceScenarioId: 's1',
      overrides: { 'demo-ac': { hoursPerDay: 4 } },
      invalidInputs: {},
    });
    expect(h.state().working.overrides['demo-ac']).not.toBe(
      data.scenarios[0]?.applianceOverrides['demo-ac']
    );
    expectUnchanged(h, () => {
      h.state().scenarioService.openInSimulator('nope');
    });
  });
});

describe('immutability and defaults', () => {
  it('no service writes to frozen data, and the Baseline is never modified (15.5)', () => {
    const frozen = deepFreeze(withScenarios([scenarioOf('s1', { 'demo-ac': { hoursPerDay: 4 } })]));
    const h = setup({ data: frozen });
    act(() => {
      const { applianceService, settingsService, simulatorService } = h.state();
      applianceService.addAppliance(VALID_DRAFT);
      settingsService.saveSettings({ ...SETTINGS_DRAFT, tariffPerKwh: '1600' });
      simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '2');
    });
    act(() => {
      const { applianceService, simulatorService, scenarioService, settingsService } = h.state();
      expect(simulatorService.saveAsNewScenario({ name: 'Plan', description: '' })).toEqual({
        ok: true,
      });
      scenarioService.openInSimulator('s1');
      settingsService.confirmExampleTariff();
      applianceService.duplicateAppliance('demo-ac');
    });
    act(() => {
      const { simulatorService, scenarioService, applianceService } = h.state();
      simulatorService.updateLinkedScenario();
      scenarioService.renameScenario('s1', 'Renamed');
      applianceService.updateAppliance('demo-ac', VALID_DRAFT);
      scenarioService.deleteScenario('s1');
      applianceService.deleteAppliance('demo-laptop');
    });
    expect(frozen.appliances).toEqual(DEMO_DATA.appliances);
    expect(frozen.settings).toEqual(DEMO_DATA.settings);
  });

  it('simulator edits leave the Baseline Appliances and Settings as the same objects (15.5)', () => {
    const h = setup();
    const { appliances, settings } = h.state();
    act(() => {
      const { simulatorService } = h.state();
      simulatorService.setOverrideInput('demo-ac', 'quantity', '3');
      simulatorService.setIncluded('demo-laptop', false);
      simulatorService.resetSimulation();
    });
    expect(h.state().appliances).toBe(appliances);
    expect(h.state().settings).toBe(settings);
  });

  it('services work with the default id source and clock', () => {
    const rendered = renderInApp(() => ({
      appliances: useAppliances(),
      service: useApplianceService(),
    }));
    act(() => {
      rendered.result.current.service.addAppliance(VALID_DRAFT);
    });
    const added = last(rendered.result.current.appliances);
    expect(added?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('command functions keep their identity across renders', () => {
    const h = setup();
    const { applianceService, settingsService, simulatorService, scenarioService } = h.state();
    act(() => {
      applianceService.addAppliance(VALID_DRAFT);
    });
    h.rerender();
    expect(h.state().applianceService.addAppliance).toBe(applianceService.addAppliance);
    expect(h.state().settingsService).toBe(settingsService);
    expect(h.state().simulatorService.setOverrideInput).toBe(simulatorService.setOverrideInput);
    expect(h.state().scenarioService.createScenario).toBe(scenarioService.createScenario);
  });
});
