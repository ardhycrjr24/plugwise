import { describe, expect, it } from 'vitest';

// Guards criterion 30.3: tests/unit/** must run in the Vitest Node environment.
describe('unit test environment', () => {
  it('runs in Node without browser globals', () => {
    expect(typeof window === 'undefined' && typeof document === 'undefined').toBe(true);
  });
});
