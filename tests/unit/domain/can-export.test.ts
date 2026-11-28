/** `canExport` (design §7.1): a pure check of in-memory data, independent of any controller. */
import { describe, expect, it } from 'vitest';
import type { PersistedData } from '@/domain/models/data-set';
import { DEMO_DATA } from '@/domain/models/demo-data';
import { canExport } from '@/domain/serialization/snapshot';

describe('canExport', () => {
  it('is true for valid data', () => {
    expect(canExport(DEMO_DATA)).toBe(true);
  });

  it('is false for data failing the snapshot check', () => {
    const [first] = DEMO_DATA.appliances;
    if (first === undefined) throw new Error('Demo_Data has appliances');
    expect(canExport({ ...DEMO_DATA, appliances: [{ ...first, powerWatts: -1 }] })).toBe(false);
  });

  it('is false, without throwing, for data that cannot be copied', () => {
    // Deliberately malformed: the guard must absorb the exception.
    const malformed = { ...DEMO_DATA, appliances: null } as unknown as PersistedData;
    expect(canExport(malformed)).toBe(false);
  });
});
