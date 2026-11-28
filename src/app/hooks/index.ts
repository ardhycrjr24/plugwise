/** Public hooks of the application layer (design §6.2, §6.3). Raw contexts are not exported. */
export { useAppliances } from './use-appliances';
export { useSettings } from './use-settings';
export { useScenarios } from './use-scenarios';
export { useIsDemoData } from './use-is-demo-data';
export { useSessionLocked } from './use-session-locked';
export { useWorkingScenario } from './use-working-scenario';
export { usePersistenceState } from './use-persistence-state';
export { usePersistenceStatus } from './use-persistence-status';
export {
  usePersistenceActions,
  type PersistenceActions,
  type ReplaceOutcome,
} from './use-persistence-actions';
export { useCanExport } from './use-can-export';
export { useExportData, type DataExport, type ExportOutcome } from './use-export-data';
export {
  useDataManagementService,
  type DataManagementService,
  type ImportIssue,
  type ImportOutcome,
  type ImportRejection,
  type ImportSource,
} from './use-data-management-service';
export { usePersistenceSync } from './use-persistence-sync';
export { usePersistenceWindowListeners } from './use-persistence-window-listeners';
export { usePersistenceHostBinding } from './use-persistence-host';
export {
  announcementForExternalLoad,
  usePersistenceAnnouncements,
  type Announce,
  type AnnouncePoliteness,
  type Announcement,
} from './use-persistence-announcements';
export { useBaselineSummary } from './use-baseline-summary';
export { useWorkingComparison } from './use-working-comparison';
export { useSimulatorView } from './use-simulator-view';
export { useScenarioComparisons } from './use-scenario-comparisons';
export { useApplianceService, type ApplianceService } from './use-appliance-service';
export { useSettingsService, type SettingsService } from './use-settings-service';
export { useSimulatorService, type SimulatorService } from './use-simulator-service';
export { useScenarioService, type ScenarioService } from './use-scenario-service';
export {
  BACKUP_FAILED_EXPORT_MESSAGE,
  BACKUP_FAILED_MESSAGE,
  CROSS_TAB_CONFLICT_MESSAGE,
  LOCKED_SESSION_MESSAGE,
  PERSISTENCE_WARNING_MESSAGE,
  PERSISTENCE_WARNING_NO_EXPORT_MESSAGE,
  REPLACE_UNAVAILABLE_MESSAGE,
  UNREADABLE_DATA_BACKED_UP_MESSAGE,
} from './messages';
export type { ShellNotice } from './messages';
export type { ActionResult, SaveSettingsResult, ServiceDeps } from './service-types';
export {
  APPLIANCE_LIMIT_MESSAGE,
  COMPARISON_UNAVAILABLE_MESSAGE,
  FIX_INPUTS_BEFORE_SAVING_MESSAGE,
  SCENARIO_LIMIT_MESSAGE,
} from './messages';
export { useClearWorkingOnLeaveSimulator } from './use-clear-working-on-leave';
