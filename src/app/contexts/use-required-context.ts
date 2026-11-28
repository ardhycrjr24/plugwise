import { useContext, type Context } from 'react';

/**
 * Reads a context whose default is `null`, which means "no provider above". Throws a clear error
 * instead of letting a component render with missing state (design §6.2).
 *
 * @param context - a context created with `null` as its default
 * @param hookName - the public hook that needs the value; named in the error
 */
export function useRequiredContext<T>(context: Context<T | null>, hookName: string): T {
  const value = useContext(context);
  if (value === null) {
    throw new Error(`${hookName} must be used inside <AppStateProvider>.`);
  }
  return value;
}
