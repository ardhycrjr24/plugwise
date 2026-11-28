import { afterEach, describe, expect, it, vi } from 'vitest';
import { logError } from '@/services/log-error';

const SENTINEL = 'SENTINEL-Appliance-Name-9f3a';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('logError', () => {
  it('writes the prefix, the context and the error name', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new TypeError('boom');
    logError('bootstrap', error);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('[PlugWise]', 'bootstrap', 'TypeError');
  });

  it('uses typeof for values that are not Error instances', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logError('ctx', 'a string');
    logError('ctx', { name: SENTINEL });
    logError('ctx', null);
    expect(spy.mock.calls).toEqual([
      ['[PlugWise]', 'ctx', 'string'],
      ['[PlugWise]', 'ctx', 'object'],
      ['[PlugWise]', 'ctx', 'object'],
    ]);
  });

  it('never writes the error message, stack or properties (28.3)', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error(`Invalid name ${SENTINEL}`), { detail: SENTINEL });
    logError('import', error);
    const output = JSON.stringify(spy.mock.calls);
    expect(output).not.toContain(SENTINEL);
    expect(spy.mock.calls[0]).toEqual(['[PlugWise]', 'import', 'Error']);
  });
});
