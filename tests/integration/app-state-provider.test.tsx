/**
 * Provider, slice contexts and selector hooks (Task 16.3; design §2.3, §6.2, §6.3, §6.3.1;
 * requirements 3.5, 18.5). Hooks run inside the real `AppStateProvider` and reducer.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  useAppliances,
  useApplianceService,
  useBaselineSummary,
  useIsDemoData,
  usePersistenceState,
  useScenarioComparisons,
  useScenarioService,
  useScenarios,
  useSettings,
  useSettingsService,
  useSimulatorService,
  useSimulatorView,
  useWorkingComparison,
  useWorkingScenario,
} from '@/app/hooks';
import { useRegisterUnsavedChanges, useUnsavedChanges } from '@/app/unsaved-changes';
import { buildBaselineSummary, compareScenario, compareScenarios } from '@/domain/calculations';
import { DEMO_DATA } from '@/domain/models/demo-data';
import type { PersistedData } from '@/domain/models/data-set';
import { renderInApp, sequentialIds, fixedClock } from '../support/app-harness';

function useEverything() {
  return {
    appliances: useAppliances(),
    settings: useSettings(),
    scenarios: useScenarios(),
    isDemoData: useIsDemoData(),
    working: useWorkingScenario(),
    baseline: useBaselineSummary(),
    workingComparison: useWorkingComparison(),
    simulatorView: useSimulatorView(),
    comparisons: useScenarioComparisons(),
    appliancesService: useApplianceService({ newId: sequentialIds('a') }),
    settingsService: useSettingsService(),
    simulatorService: useSimulatorService({ newId: sequentialIds('s'), now: fixedClock }),
    scenarioService: useScenarioService({ newId: sequentialIds('s'), now: fixedClock }),
  };
}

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

describe('hooks outside AppStateProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const cases: readonly (readonly [string, () => unknown])[] = [
    ['useAppliances', useAppliances],
    ['useSettings', useSettings],
    ['useScenarios', useScenarios],
    ['useIsDemoData', useIsDemoData],
    ['useWorkingScenario', useWorkingScenario],
    ['usePersistenceState', usePersistenceState],
    ['useBaselineSummary', useBaselineSummary],
    ['useWorkingComparison', useWorkingComparison],
    ['useSimulatorView', useSimulatorView],
    ['useScenarioComparisons', useScenarioComparisons],
    ['useApplianceService', useApplianceService],
    ['useSettingsService', useSettingsService],
    ['useSimulatorService', useSimulatorService],
    ['useScenarioService', useScenarioService],
    ['useUnsavedChanges', useUnsavedChanges],
    ['useRegisterUnsavedChanges', () => useRegisterUnsavedChanges(true)],
  ];

  it.each(cases)('%s throws an error that names the provider', (_name, hook) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(hook)).toThrow(/AppStateProvider/);
  });
});

describe('AppStateProvider slices', () => {
  it('publishes each slice of the initial state without copying', () => {
    const { result } = renderInApp(useEverything);
    expect(result.current.appliances).toBe(DEMO_DATA.appliances);
    expect(result.current.settings).toBe(DEMO_DATA.settings);
    expect(result.current.scenarios).toBe(DEMO_DATA.scenarios);
    expect(result.current.isDemoData).toBe(true);
    expect(result.current.working.overrides).toEqual({});
  });

  it('keeps every slice that an action does not touch (same reference)', () => {
    const { result } = renderInApp(useEverything);
    const before = result.current;
    act(() => {
      expect(
        result.current.settingsService.saveSettings({ ...SETTINGS_DRAFT, tariffPerKwh: '2000' })
      ).toEqual({
        ok: true,
      });
    });
    expect(result.current.settings).not.toBe(before.settings);
    expect(result.current.appliances).toBe(before.appliances);
    expect(result.current.scenarios).toBe(before.scenarios);
    expect(result.current.working).toBe(before.working);
    expect(result.current.isDemoData).toBe(before.isDemoData);

    const afterSettings = result.current;
    act(() => {
      result.current.appliancesService.addAppliance(VALID_DRAFT);
    });
    expect(result.current.appliances).not.toBe(afterSettings.appliances);
    expect(result.current.isDemoData).toBe(false);
    expect(result.current.settings).toBe(afterSettings.settings);
    expect(result.current.scenarios).toBe(afterSettings.scenarios);
    expect(result.current.working).toBe(afterSettings.working);
  });
});

describe('selector hooks', () => {
  it('return the domain results for the current slices', () => {
    const { result } = renderInApp(useEverything);
    expect(result.current.baseline).toEqual(
      buildBaselineSummary(DEMO_DATA.appliances, DEMO_DATA.settings)
    );
    expect(result.current.workingComparison).toEqual(
      compareScenario(DEMO_DATA.appliances, {}, DEMO_DATA.settings)
    );
    expect(result.current.comparisons).toEqual(
      compareScenarios(DEMO_DATA.appliances, [], DEMO_DATA.settings)
    );
    expect(result.current.simulatorView.kind).toBe('ready');
  });

  it('recompute in the same render that shows the new state (3.5)', () => {
    const { result } = renderInApp(useEverything);
    act(() => {
      result.current.appliancesService.deleteAppliance('demo-ac');
    });
    expect(result.current.appliances).toHaveLength(2);
    expect(result.current.baseline).toEqual(
      buildBaselineSummary(result.current.appliances, result.current.settings)
    );
  });

  it('keep the same result object while their inputs are unchanged', () => {
    const { result, rerender } = renderInApp(useEverything);
    const before = result.current;
    rerender();
    expect(result.current.baseline).toBe(before.baseline);
    expect(result.current.workingComparison).toBe(before.workingComparison);
    expect(result.current.simulatorView).toBe(before.simulatorView);
    expect(result.current.comparisons).toBe(before.comparisons);
  });

  it('do not recompute for slices they do not read', () => {
    const { result } = renderInApp(useEverything);
    const before = result.current;
    act(() => {
      result.current.simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '4');
    });
    // The Working_Scenario changed: only the Simulator selectors move.
    expect(result.current.baseline).toBe(before.baseline);
    expect(result.current.comparisons).toBe(before.comparisons);
    expect(result.current.workingComparison).not.toBe(before.workingComparison);
    expect(result.current.simulatorView).not.toBe(before.simulatorView);

    const afterOverride = result.current;
    act(() => {
      expect(
        result.current.scenarioService.createScenario({ name: 'Plan', description: '' })
      ).toEqual({
        ok: true,
      });
    });
    // A Scenario was added: Baseline and the working comparison read no Scenario.
    expect(result.current.baseline).toBe(afterOverride.baseline);
    expect(result.current.workingComparison).toBe(afterOverride.workingComparison);
    expect(result.current.comparisons).not.toBe(afterOverride.comparisons);
  });

  it('give the Simulator and the Comparison_View the same numbers for the same Overrides (18.5)', () => {
    const { result } = renderInApp(useEverything);
    act(() => {
      result.current.simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '4');
    });
    act(() => {
      expect(
        result.current.simulatorService.saveAsNewScenario({ name: 'Less AC', description: '' })
      ).toEqual({
        ok: true,
      });
    });
    const view = result.current.simulatorView;
    const comparisons = result.current.comparisons;
    const savedId = result.current.scenarios[0]?.id ?? '';
    expect(view.kind).toBe('ready');
    expect(comparisons.ok).toBe(true);
    if (view.kind === 'ready' && comparisons.ok) {
      expect(comparisons.value.byScenarioId[savedId]).toEqual(view.comparison);
    }
  });
});

describe('useSimulatorView states (OD-20)', () => {
  it('is invalidInputs with Baseline totals only while an input is invalid', () => {
    const { result } = renderInApp(useEverything);
    act(() => {
      result.current.simulatorService.setOverrideInput('demo-ac', 'hoursPerDay', '99');
    });
    const view = result.current.simulatorView;
    expect(view.kind).toBe('invalidInputs');
    expect(view.canSave).toBe(false);
    expect(Object.keys(view).sort()).toEqual(['baseline', 'canSave', 'kind']);
  });

  it('is unavailable when the data cannot be calculated', () => {
    const broken: PersistedData = {
      ...DEMO_DATA,
      appliances: [{ ...DEMO_DATA.appliances[0]!, powerWatts: 0 }],
    };
    const { result } = renderInApp(useEverything, { data: broken });
    expect(result.current.simulatorView.kind).toBe('unavailable');
    expect(result.current.simulatorView.canSave).toBe(false);
  });
});

describe('usePersistenceState', () => {
  interface FakeState {
    readonly status: string;
  }
  function createFakeStore(initial: FakeState) {
    let state = initial;
    const listeners = new Set<() => void>();
    return {
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      set(next: FakeState) {
        state = next;
        listeners.forEach((listener) => listener());
      },
      listenerCount: () => listeners.size,
    };
  }

  it('is null when the provider has no status store', () => {
    const { result } = renderInApp(usePersistenceState);
    expect(result.current).toBeNull();
  });

  it('reads the store and re-renders when it notifies', () => {
    const store = createFakeStore({ status: 'ok' });
    const { result, unmount } = renderInApp(usePersistenceState, { persistence: store });
    expect(result.current).toEqual({ status: 'ok' });
    act(() => {
      store.set({ status: 'failing' });
    });
    expect(result.current).toEqual({ status: 'failing' });
    expect(store.listenerCount()).toBe(1);
    unmount();
    expect(store.listenerCount()).toBe(0);
  });
});
