import { describe, expect, it, vi } from 'vitest';
import { createRootErrorHandlers } from '@/app/root-error-handlers';
describe('createRootErrorHandlers', () => {
  const info = { componentStack: 'at Secret user data' };
  it('does not log caught errors, because the boundaries already did', () => {
    const log = vi.fn();
    createRootErrorHandlers(log).onCaughtError(new Error('secret'), { ...info });
    expect(log).not.toHaveBeenCalled();
  });
  it('logs uncaught and recoverable errors with a fixed context and only the error value', () => {
    const log = vi.fn();
    const handlers = createRootErrorHandlers(log);
    const error = new Error('secret');
    handlers.onUncaughtError(error, { ...info });
    handlers.onRecoverableError(error, { ...info });
    expect(log.mock.calls).toEqual([
      ['uncaughtError', error],
      ['recoverableError', error],
    ]);
  });
});
