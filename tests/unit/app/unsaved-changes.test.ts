/**
 * Pure part of the unsaved-changes registry (Task 16.3; design §6.5, D-19): the set logic and the
 * Working_Scenario rule. The hook wiring is covered in tests/integration/unsaved-changes.test.tsx.
 */
import { describe, expect, it } from 'vitest';
import { createUnsavedChangesRegistry, isWorkingScenarioDirty } from '@/app/unsaved-changes';
import { EMPTY_WORKING } from '@/app/state/initial-state';

describe('createUnsavedChangesRegistry', () => {
  it('starts clean', () => {
    expect(createUnsavedChangesRegistry().hasUnsavedChanges()).toBe(false);
  });

  it('is dirty while any source is dirty and clean once every source is clean', () => {
    const registry = createUnsavedChangesRegistry();
    registry.setDirty('form', true);
    registry.setDirty('import', true);
    expect(registry.hasUnsavedChanges()).toBe(true);
    registry.setDirty('form', false);
    expect(registry.hasUnsavedChanges()).toBe(true);
    registry.setDirty('import', false);
    expect(registry.hasUnsavedChanges()).toBe(false);
  });

  it('counts a source once, and cleaning an unknown source is harmless', () => {
    const registry = createUnsavedChangesRegistry();
    registry.setDirty('form', true);
    registry.setDirty('form', true);
    registry.setDirty('form', false);
    registry.setDirty('never-registered', false);
    expect(registry.hasUnsavedChanges()).toBe(false);
  });

  it('keeps registries independent', () => {
    const first = createUnsavedChangesRegistry();
    const second = createUnsavedChangesRegistry();
    first.setDirty('form', true);
    expect(second.hasUnsavedChanges()).toBe(false);
  });
});

describe('isWorkingScenarioDirty', () => {
  it('is false for the empty Working_Scenario', () => {
    expect(isWorkingScenarioDirty(EMPTY_WORKING)).toBe(false);
  });

  it('is false when only the link or the reset counter is set', () => {
    expect(
      isWorkingScenarioDirty({ ...EMPTY_WORKING, sourceScenarioId: 's1', resetCounter: 3 })
    ).toBe(false);
  });

  it('is true for any Override', () => {
    expect(
      isWorkingScenarioDirty({ ...EMPTY_WORKING, overrides: { 'demo-ac': { isExcluded: true } } })
    ).toBe(true);
  });

  it('is true for any invalid input entry', () => {
    expect(
      isWorkingScenarioDirty({
        ...EMPTY_WORKING,
        invalidInputs: { 'demo-ac': { hoursPerDay: { raw: 'x', message: 'bad' } } },
      })
    ).toBe(true);
  });

  it('is false for an Appliance entry without fields', () => {
    expect(isWorkingScenarioDirty({ ...EMPTY_WORKING, invalidInputs: { 'demo-ac': {} } })).toBe(
      false
    );
  });
});
