/**
 * Unsaved-changes registry wiring (Task 16.3; design §6.5, §7.10; D-19; requirements 27.5, 40).
 * Sources: open dirty forms and dialogs, a pending import (all through `useRegisterUnsavedChanges`)
 * and the Working_Scenario (reported by the provider). The controller's `pending` source has no
 * contract yet (Task 18); it will use the same registration hook.
 */
import { StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppStateProvider } from '@/app/contexts';
import {
  useScenarioService,
  useScenarios,
  useSimulatorService,
  useWorkingScenario,
} from '@/app/hooks';
import { createInitialState } from '@/app/state/initial-state';
import { useRegisterUnsavedChanges, useUnsavedChanges } from '@/app/unsaved-changes';
import { DEMO_DATA } from '@/domain/models/demo-data';

interface ProbeProps {
  readonly applianceFormDirty: boolean;
  readonly settingsFormDirty: boolean;
  readonly scenarioDialogDirty: boolean;
  readonly importPending: boolean;
}

const CLEAN: ProbeProps = {
  applianceFormDirty: false,
  settingsFormDirty: false,
  scenarioDialogDirty: false,
  importPending: false,
};

function wrapperWith(strict: boolean) {
  return ({ children }: { children: ReactNode }) => {
    const provider = (
      <AppStateProvider initialState={createInitialState(DEMO_DATA)}>{children}</AppStateProvider>
    );
    return strict ? <StrictMode>{provider}</StrictMode> : provider;
  };
}

function renderRegistry(props: ProbeProps = CLEAN, strict = false) {
  return renderHook(
    (current: ProbeProps) => {
      useRegisterUnsavedChanges(current.applianceFormDirty);
      useRegisterUnsavedChanges(current.settingsFormDirty);
      useRegisterUnsavedChanges(current.scenarioDialogDirty);
      useRegisterUnsavedChanges(current.importPending);
      return {
        unsaved: useUnsavedChanges(),
        working: useWorkingScenario(),
        savedScenarios: useScenarios(),
        simulator: useSimulatorService(),
        scenarios: useScenarioService(),
      };
    },
    { initialProps: props, wrapper: wrapperWith(strict) }
  );
}

describe('unsaved-changes registry in the provider', () => {
  it('is clean when nothing is open, dirty or pending', () => {
    const { result } = renderRegistry();
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it.each([
    'applianceFormDirty',
    'settingsFormDirty',
    'scenarioDialogDirty',
    'importPending',
  ] as const)('%s makes the tab dirty and cleans up when it becomes clean', (source) => {
    const { result, rerender } = renderRegistry();
    rerender({ ...CLEAN, [source]: true });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
    rerender(CLEAN);
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('stays dirty until every source is clean', () => {
    const { result, rerender } = renderRegistry();
    rerender({ ...CLEAN, applianceFormDirty: true, importPending: true });
    rerender({ ...CLEAN, importPending: true });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
    rerender(CLEAN);
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('removes a source when its component unmounts', () => {
    const { result } = renderRegistry();
    const probe = renderHook(() => useRegisterUnsavedChanges(true), {
      wrapper: ({ children }) => (
        <AppStateProvider initialState={createInitialState(DEMO_DATA)}>{children}</AppStateProvider>
      ),
    });
    probe.unmount();
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);

    const withSource = renderHook(
      () => {
        useRegisterUnsavedChanges(true);
        return useUnsavedChanges();
      },
      { wrapper: wrapperWith(false) }
    );
    expect(withSource.result.current.hasUnsavedChanges()).toBe(true);
    const reader = withSource.result.current;
    withSource.unmount();
    expect(reader.hasUnsavedChanges()).toBe(false);
  });

  it('survives React StrictMode double mounting', () => {
    const { result, rerender } = renderRegistry(CLEAN, true);
    rerender({ ...CLEAN, settingsFormDirty: true });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
    rerender(CLEAN);
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('returns the same reader on every render', () => {
    const { result, rerender } = renderRegistry();
    const first = result.current.unsaved;
    rerender({ ...CLEAN, applianceFormDirty: true });
    expect(result.current.unsaved).toBe(first);
  });
});

describe('Working_Scenario as a source (3)', () => {
  it('an Override makes the tab dirty, and resetting the simulation cleans it', () => {
    const { result } = renderRegistry();
    act(() => {
      result.current.simulator.setOverrideInput('demo-ac', 'hoursPerDay', '4');
    });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
    act(() => {
      result.current.simulator.resetSimulation();
    });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('an invalid input entry alone makes the tab dirty', () => {
    const { result } = renderRegistry();
    act(() => {
      result.current.simulator.setOverrideInput('demo-ac', 'hoursPerDay', 'abc');
    });
    expect(result.current.working.overrides).toEqual({});
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
  });

  it('an exclusion is an Override, and re-including cleans it', () => {
    const { result } = renderRegistry();
    act(() => {
      result.current.simulator.setIncluded('demo-ac', false);
    });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
    act(() => {
      result.current.simulator.setIncluded('demo-ac', true);
    });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('a saved Scenario opened without Overrides is not an Unsaved_Change', () => {
    const { result } = renderRegistry();
    act(() => {
      result.current.scenarios.createScenario({ name: 'Plan', description: '' });
    });
    const savedId = result.current.savedScenarios[0]?.id ?? '';
    act(() => {
      result.current.scenarios.openInSimulator(savedId);
    });
    expect(result.current.working.sourceScenarioId).toBe(savedId);
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('saving the Working_Scenario keeps it dirty until it is reset (the Overrides are still unsaved edits)', () => {
    const { result } = renderRegistry();
    act(() => {
      result.current.simulator.setOverrideInput('demo-ac', 'hoursPerDay', '4');
    });
    act(() => {
      result.current.simulator.saveAsNewScenario({ name: 'Plan', description: '' });
    });
    expect(result.current.working.sourceScenarioId).not.toBeNull();
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(true);
    act(() => {
      result.current.simulator.resetSimulation();
    });
    expect(result.current.unsaved.hasUnsavedChanges()).toBe(false);
  });

  it('cleans up when the provider unmounts', () => {
    const { result, unmount } = renderRegistry();
    act(() => {
      result.current.simulator.setIncluded('demo-ac', false);
    });
    const reader = result.current.unsaved;
    unmount();
    expect(reader.hasUnsavedChanges()).toBe(false);
  });
});
