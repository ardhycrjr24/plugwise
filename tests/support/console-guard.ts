import { afterEach, beforeEach, expect, vi, type MockInstance } from 'vitest';
const METHODS = ['error', 'warn', 'log', 'info', 'debug'] as const;
type ConsoleMethod = (typeof METHODS)[number];
export type ConsoleSpies = Record<ConsoleMethod, MockInstance>;
/**
 * Spies on every console method for each test and fails the test when any call was not expected.
 * Expected calls are removed by the test through `clearExpected`, so the final check sees the rest.
 */
export function guardConsole(): ConsoleSpies {
  const spies = {} as ConsoleSpies;
  beforeEach(() => {
    for (const method of METHODS)
      spies[method] = vi.spyOn(console, method).mockImplementation(() => {});
  });
  afterEach(() => {
    const calls = METHODS.flatMap((method) =>
      spies[method].mock.calls.map((args) => `${method}: ${args.map(String).join(' ')}`)
    );
    vi.restoreAllMocks();
    expect(calls).toEqual([]);
  });
  return spies;
}
