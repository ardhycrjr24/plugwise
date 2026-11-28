/**
 * D-2: an Override can change exactly four fields, and power is never one of them.
 *
 * The `@ts-expect-error` lines below are real compile-time checks. They are allowed despite the
 * project's ban on `@ts-ignore` and `@ts-nocheck` because `@ts-expect-error` fails the build
 * (`npm run typecheck`, error TS2578) as soon as the line below it stops being a type error.
 * If `powerWatts` ever becomes overridable, the typecheck fails and this test file must change.
 */
import { describe, expect, it } from 'vitest';
import {
  OVERRIDABLE_FIELDS,
  type ApplianceOverride,
  type OverridableField,
} from '@/domain/models/scenario';

describe('OVERRIDABLE_FIELDS (D-2)', () => {
  it('is exactly the four overridable keys in design order', () => {
    expect(OVERRIDABLE_FIELDS).toEqual(['hoursPerDay', 'daysPerPeriod', 'quantity', 'isExcluded']);
    expect(OVERRIDABLE_FIELDS).toHaveLength(4);
  });

  it('does not contain powerWatts, name, category or description', () => {
    const fields: readonly string[] = OVERRIDABLE_FIELDS;
    for (const forbidden of ['powerWatts', 'name', 'category', 'description']) {
      expect(fields).not.toContain(forbidden);
    }
  });

  it('rejects non-overridable keys in ApplianceOverride at compile time', () => {
    // @ts-expect-error powerWatts is not overridable (D-2)
    const withPower: ApplianceOverride = { powerWatts: 1 };
    // @ts-expect-error name is not overridable (D-2)
    const withName: ApplianceOverride = { name: 'x' };
    // @ts-expect-error category is not overridable (D-2)
    const withCategory: ApplianceOverride = { category: 'Other' };
    // @ts-expect-error description is not overridable (D-2)
    const withDescription: ApplianceOverride = { description: 'x' };
    const allowed: ApplianceOverride = {
      hoursPerDay: 1,
      daysPerPeriod: 1,
      quantity: 1,
      isExcluded: false,
    };
    expect(Object.keys(allowed)).toEqual([...OVERRIDABLE_FIELDS]);
    expect([withPower, withName, withCategory, withDescription]).toHaveLength(4);
  });

  it('rejects non-overridable names as OverridableField at compile time', () => {
    // @ts-expect-error powerWatts is not an OverridableField (D-2)
    const power: OverridableField = 'powerWatts';
    // @ts-expect-error name is not an OverridableField (D-2)
    const name: OverridableField = 'name';
    const quantity: OverridableField = 'quantity';
    expect([power, name, quantity]).toHaveLength(3);
  });
});
