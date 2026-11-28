/**
 * Public entry of the contexts folder. Only the provider and the status-store contract are
 * exported: the raw contexts stay internal so components must use the hooks (design §6.2).
 */
export { AppStateProvider } from './app-state-provider';
export type { PersistenceStatusStore } from './persistence-status';
export { UNAVAILABLE_PERSISTENCE_STORE } from './unavailable-persistence-store';
