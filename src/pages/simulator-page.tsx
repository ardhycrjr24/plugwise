import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Plus, RotateCcw, Save } from 'lucide-react';
import {
  useApplianceService,
  useAppliances,
  useScenarios,
  useSettings,
  useSimulatorService,
  useSimulatorView,
  useWorkingScenario,
  type ActionResult,
  type ServiceDeps,
} from '@/app/hooks';
import { ApplianceFormDialog } from '@/components/appliances/appliance-form-dialog';
import { Button } from '@/components/shared/button';
import { Disclaimer } from '@/components/shared/disclaimer';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeading } from '@/components/shared/page-heading';
import { ComparisonSummary } from '@/components/simulator/comparison-summary';
import { InvalidInputsNotice } from '@/components/simulator/invalid-inputs-notice';
import { SaveScenarioDialog } from '@/components/simulator/save-scenario-dialog';
import { SimulatorTable } from '@/components/simulator/simulator-table';
import { UnavailableNotice } from '@/components/simulator/unavailable-notice';
import { UpdateScenarioDialog } from '@/components/simulator/update-scenario-dialog';
import type { ApplianceDraft, ApplianceId } from '@/domain/models/appliance';
import type { OverridableNumericField } from '@/domain/models/scenario';
import type { ScenarioMetaDraft } from '@/domain/validation';
import { useAnnouncer } from '@/hooks/use-announcer';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { APPLIANCE_ADDED_MESSAGE, fieldsNeedAttentionMessage } from './appliances-messages';
import { ADD_APPLIANCE_LABEL, NO_APPLIANCES_MESSAGE } from './dashboard-messages';
import {
  ACTIONS_HEADING,
  APPLIANCE_USAGE_HEADING,
  COMPARISON_HEADING,
  COMPARISON_HIDDEN_ANNOUNCEMENT,
  COMPARISON_UNAVAILABLE_ANNOUNCEMENT,
  COMPARISON_UPDATED_MESSAGE,
  FIX_INPUTS_BEFORE_SAVING_TEXT,
  NO_APPLIANCES_HINT,
  RESET_SIMULATION_LABEL,
  SAVE_AS_NEW_SCENARIO_LABEL,
  SCENARIO_NOT_FOUND_MESSAGE,
  SCENARIO_SAVED_MESSAGE,
  SCENARIO_UPDATED_MESSAGE,
  SIMULATION_RESET_MESSAGE,
  SIMULATOR_HINT,
  SIMULATOR_PAGE_TITLE,
  updateScenarioLabel,
} from './simulator-messages';

interface SectionProps {
  title: string;
  children: ReactNode;
}

function Section({ title, children }: SectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

type DialogKind = 'save' | 'update' | 'addAppliance';

export interface SimulatorPageProps {
  /** Injected id source and clock for the services; defaults are the production ones. */
  deps?: ServiceDeps;
}

/**
 * What-if Simulator (Requirements 15, 16, 12.2, 12.4–12.7, 17.10, 17.13). It reads the Working_
 * Scenario and the derived `SimulatorView` and sends every edit to the Simulator service, so the
 * Baseline is never touched here (15.5). Leaving the page clears the Working_Scenario in the
 * router, not here (design §5.6).
 */
export function SimulatorPage({ deps }: SimulatorPageProps) {
  useDocumentTitle(`${SIMULATOR_PAGE_TITLE} — PlugWise`);
  const appliances = useAppliances();
  const settings = useSettings();
  const scenarios = useScenarios();
  const working = useWorkingScenario();
  const view = useSimulatorView();
  const service = useSimulatorService(deps);
  const applianceService = useApplianceService();
  const announce = useAnnouncer();
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const previousKind = useRef(view.kind);
  const isEmpty = appliances.length === 0;
  const linked =
    working.sourceScenarioId === null
      ? undefined
      : scenarios.find((scenario) => scenario.id === working.sourceScenarioId);
  const saveHelpId = useId();
  const hasInvalidInputs = view.kind === 'invalidInputs';

  // Announce only when the kind of result changes, not on every keystroke (33.8: once per event).
  useEffect(() => {
    if (previousKind.current === view.kind) return;
    previousKind.current = view.kind;
    if (view.kind === 'invalidInputs') {
      announce(COMPARISON_HIDDEN_ANNOUNCEMENT, 'assertive');
    } else if (view.kind === 'unavailable') {
      announce(COMPARISON_UNAVAILABLE_ANNOUNCEMENT, 'assertive');
    } else {
      announce(COMPARISON_UPDATED_MESSAGE, 'polite');
    }
  }, [view.kind, announce]);

  // Stable wrappers (the service object is memoized), so memoized rows skip unrelated renders.
  const handleInputChange = useCallback(
    (id: ApplianceId, field: OverridableNumericField, raw: string): void => {
      service.setOverrideInput(id, field, raw);
    },
    [service]
  );
  const handleIncludedChange = useCallback(
    (id: ApplianceId, isIncluded: boolean): void => {
      service.setIncluded(id, isIncluded);
    },
    [service]
  );
  const closeDialog = (): void => {
    setDialog(null);
  };
  const handleReset = (): void => {
    service.resetSimulation();
    announce(SIMULATION_RESET_MESSAGE, 'polite');
  };
  const handleSave = (meta: ScenarioMetaDraft): ActionResult => {
    const result = service.saveAsNewScenario(meta);
    if (result.ok) {
      announce(SCENARIO_SAVED_MESSAGE, 'polite');
      closeDialog();
    } else if (result.reason === 'validation') {
      announce(fieldsNeedAttentionMessage(Object.keys(result.errors).length), 'assertive');
    } else if (result.reason === 'limit') {
      announce(result.message, 'assertive');
    }
    return result;
  };
  const handleConfirmUpdate = (): void => {
    const result = service.updateLinkedScenario();
    if (result.ok) {
      announce(SCENARIO_UPDATED_MESSAGE, 'polite');
    } else if (result.reason === 'notFound') {
      announce(SCENARIO_NOT_FOUND_MESSAGE, 'assertive');
    }
    closeDialog();
  };
  // Same add flow as the Dashboard (15.11). The dialog guards against a second submit itself.
  const handleAddApplianceSubmit = (draft: ApplianceDraft): ActionResult => {
    const result = applianceService.addAppliance(draft);
    if (result.ok) {
      announce(APPLIANCE_ADDED_MESSAGE, 'polite');
      closeDialog();
    } else if (result.reason === 'validation') {
      announce(fieldsNeedAttentionMessage(Object.keys(result.errors).length), 'assertive');
    } else if (result.reason === 'limit') {
      announce(result.message, 'assertive');
    }
    return result;
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeading title={SIMULATOR_PAGE_TITLE} />
      <p className="text-ink-muted">{SIMULATOR_HINT}</p>
      <Disclaimer />
      {isEmpty ? (
        <EmptyState
          title={NO_APPLIANCES_MESSAGE}
          action={
            <Button
              variant="primary"
              onClick={() => {
                setDialog('addAppliance');
              }}
            >
              <Plus size={16} aria-hidden="true" />
              {ADD_APPLIANCE_LABEL}
            </Button>
          }
        >
          {NO_APPLIANCES_HINT}
        </EmptyState>
      ) : (
        <Section title={APPLIANCE_USAGE_HEADING}>
          <SimulatorTable
            appliances={appliances}
            overrides={working.overrides}
            invalidInputs={working.invalidInputs}
            resetCounter={working.resetCounter}
            onInputChange={handleInputChange}
            onIncludedChange={handleIncludedChange}
          />
        </Section>
      )}
      <Section title={COMPARISON_HEADING}>
        {view.kind === 'ready' && <ComparisonSummary comparison={view.comparison} />}
        {view.kind === 'invalidInputs' && <InvalidInputsNotice baseline={view.baseline} />}
        {view.kind === 'unavailable' && <UnavailableNotice />}
      </Section>
      <Section title={ACTIONS_HEADING}>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={handleReset}>
            <RotateCcw size={16} aria-hidden="true" />
            {RESET_SIMULATION_LABEL}
          </Button>
          <Button
            variant="primary"
            disabled={!view.canSave}
            aria-describedby={hasInvalidInputs ? saveHelpId : undefined}
            onClick={() => {
              setDialog('save');
            }}
          >
            <Save size={16} aria-hidden="true" />
            {SAVE_AS_NEW_SCENARIO_LABEL}
          </Button>
          {linked !== undefined && (
            <Button
              disabled={!view.canSave}
              aria-describedby={hasInvalidInputs ? saveHelpId : undefined}
              onClick={() => {
                setDialog('update');
              }}
            >
              {updateScenarioLabel(linked.name)}
            </Button>
          )}
        </div>
        {hasInvalidInputs && (
          <p id={saveHelpId} className="font-medium text-danger">
            {FIX_INPUTS_BEFORE_SAVING_TEXT}
          </p>
        )}
      </Section>
      {dialog === 'save' && <SaveScenarioDialog onSubmit={handleSave} onCancel={closeDialog} />}
      {dialog === 'update' && linked !== undefined && (
        <UpdateScenarioDialog
          scenarioName={linked.name}
          onConfirm={handleConfirmUpdate}
          onCancel={closeDialog}
        />
      )}
      {dialog === 'addAppliance' && (
        <ApplianceFormDialog
          appliance={null}
          billingPeriodDays={settings.billingPeriodDays}
          onSubmit={handleAddApplianceSubmit}
          onCancel={closeDialog}
        />
      )}
    </div>
  );
}
