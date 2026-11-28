import type { Dispatch } from 'react';
import { DispatchContext } from '../contexts/app-contexts';
import { useRequiredContext } from '../contexts/use-required-context';
import type { AppAction } from '../state/app-actions';

/** The reducer's `dispatch`. For service hooks only; pages call the service hooks instead. */
export function useAppDispatch(): Dispatch<AppAction> {
  return useRequiredContext(DispatchContext, 'useAppDispatch');
}
