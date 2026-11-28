import { useEffect, useRef } from 'react';
import { isLeavingSimulator, type RouteMatch } from '../router';
import { useAppDispatch } from './use-app-dispatch';
/**
 * Clears the Working_Scenario when navigation leaves `#/simulator` (27.5, A-24; design §9.1: the
 * shell's route-transition effect). It never runs for the first render, and StrictMode's effect
 * replay finds `previous` equal to `match`, so it cannot clear twice. Dispatching on an already
 * empty Working_Scenario leaves the state unchanged.
 */
export function useClearWorkingOnLeaveSimulator(match: RouteMatch): void {
  const dispatch = useAppDispatch();
  const previous = useRef<RouteMatch | null>(null);
  useEffect(() => {
    if (isLeavingSimulator(previous.current, match)) dispatch({ type: 'workingCleared' });
    previous.current = match;
  }, [match, dispatch]);
}
