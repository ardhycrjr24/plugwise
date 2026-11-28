import type { RootOptions } from 'react-dom/client';
/** A fixed developer-written context label and the caught value (see `logError`). */
type ErrorLogger = (context: string, error: unknown) => void;
const UNCAUGHT_CONTEXT = 'uncaughtError';
const RECOVERABLE_CONTEXT = 'recoverableError';
/**
 * React 19 root error options (design §10.7, 28.3).
 *
 * - `onCaughtError` logs nothing. Both error boundaries already pass every error they catch to
 *   `logError` from `componentDidCatch`, so logging here would duplicate the line, and React's
 *   default handler would print the raw error message and component stack.
 * - `onUncaughtError` and `onRecoverableError` log only a fixed context and the error name; the
 *   component stack and message are dropped because they can contain user data.
 */
export function createRootErrorHandlers(
  log: ErrorLogger
): Required<Pick<RootOptions, 'onCaughtError' | 'onUncaughtError' | 'onRecoverableError'>> {
  return {
    onCaughtError: () => {
      // Intentionally silent: the boundary that caught the error has already logged it.
    },
    onUncaughtError: (error) => {
      log(UNCAUGHT_CONTEXT, error);
    },
    onRecoverableError: (error) => {
      log(RECOVERABLE_CONTEXT, error);
    },
  };
}
