import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import {
  SCENARIO_LIMIT_MESSAGE,
  useScenarioComparisons,
  useScenarioService,
  useScenarios,
  type ActionResult,
  type ServiceDeps,
} from '@/app/hooks';
import { ComparisonView } from '@/components/scenarios/comparison-view';
import { CreateScenarioDialog } from '@/components/scenarios/create-scenario-dialog';
import { DeleteScenarioDialog } from '@/components/scenarios/delete-scenario-dialog';
import { RenameScenarioDialog } from '@/components/scenarios/rename-scenario-dialog';
import { ScenarioList } from '@/components/scenarios/scenario-list';
import { Button } from '@/components/shared/button';
import { Disclaimer } from '@/components/shared/disclaimer';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeading } from '@/components/shared/page-heading';
import { compareScenarioRecency } from '@/domain/calculations';
import { MAX_SCENARIOS } from '@/domain/models/limits';
import type { Scenario } from '@/domain/models/scenario';
import type { ScenarioMetaDraft } from '@/domain/validation';
import { useAnnouncer } from '@/hooks/use-announcer';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { fieldsNeedAttentionMessage } from './appliances-messages';
import {
  COMPARE_HEADING,
  CREATE_SCENARIO_LABEL,
  NO_SCENARIOS_HINT,
  NO_SCENARIOS_MESSAGE,
  SAVED_SCENARIOS_HEADING,
  SCENARIOS_HINT,
  SCENARIOS_PAGE_TITLE,
  SCENARIO_CREATED_MESSAGE,
  SCENARIO_DELETED_MESSAGE,
  SCENARIO_RENAMED_MESSAGE,
  addedToComparisonMessage,
  removedFromComparisonMessage,
} from './scenarios-messages';
import { COMPARISON_UNAVAILABLE_NOTICE, SCENARIO_NOT_FOUND_MESSAGE } from './simulator-messages';

const CREATE_BUTTON_ATTRIBUTE = 'data-create-scenario';
const LIMIT_MESSAGE_ID = 'scenario-limit-message';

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

type DialogState =
  { kind: 'create' } | { kind: 'rename'; id: string } | { kind: 'delete'; id: string };

export interface ScenariosPageProps {
  /** Injected id source and clock for the service; defaults are the production ones. */
  deps?: ServiceDeps;
}

/**
 * Saved Scenarios and the Comparison_View (Requirements 17, 18, 19.5, 15.9, 15.17). The list is
 * shown newest first (DP-8). The comparison selection is ordered, page-local state that is not
 * persisted (DP-29, A-50); a deleted Scenario drops out of it (17.6, 18.8).
 */
export function ScenariosPage({ deps }: ScenariosPageProps) {
  useDocumentTitle(`${SCENARIOS_PAGE_TITLE} — PlugWise`);
  const scenarios = useScenarios();
  const comparisons = useScenarioComparisons();
  const service = useScenarioService(deps);
  const announce = useAnnouncer();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [focusRequest, setFocusRequest] = useState(0);
  const pageRef = useRef<HTMLDivElement>(null);
  const sorted = useMemo(() => [...scenarios].sort(compareScenarioRecency), [scenarios]);
  const selected = useMemo(
    () =>
      selectedIds.flatMap((id) => {
        const scenario = scenarios.find((candidate) => candidate.id === id);
        return scenario === undefined ? [] : [scenario];
      }),
    [selectedIds, scenarios]
  );
  const isAtLimit = scenarios.length >= MAX_SCENARIOS;

  // After a confirmed delete the card that held focus is gone; the dialog's own focus return runs
  // in a microtask, so this queues behind it and has the last word.
  useEffect(() => {
    if (focusRequest === 0) return;
    queueMicrotask(() => {
      pageRef.current?.querySelector<HTMLElement>(`[${CREATE_BUTTON_ATTRIBUTE}]`)?.focus();
    });
  }, [focusRequest]);

  const closeDialog = (): void => {
    setDialog(null);
  };

  const announceFailure = (result: Exclude<ActionResult, { ok: true }>): void => {
    if (result.reason === 'validation') {
      announce(fieldsNeedAttentionMessage(Object.keys(result.errors).length), 'assertive');
    } else if (result.reason === 'limit') {
      announce(result.message, 'assertive');
    } else {
      announce(SCENARIO_NOT_FOUND_MESSAGE, 'assertive');
    }
  };

  const handleCreate = (meta: ScenarioMetaDraft): ActionResult => {
    const result = service.createScenario(meta);
    if (result.ok) {
      announce(SCENARIO_CREATED_MESSAGE, 'polite');
      closeDialog();
    } else {
      announceFailure(result);
    }
    return result;
  };

  const handleRename = (id: string, name: string): ActionResult => {
    const result = service.renameScenario(id, name);
    if (result.ok) {
      announce(SCENARIO_RENAMED_MESSAGE, 'polite');
      closeDialog();
    } else {
      announceFailure(result);
      if (result.reason === 'notFound') closeDialog();
    }
    return result;
  };

  const handleConfirmDelete = (id: string): void => {
    service.deleteScenario(id);
    setSelectedIds((current) => current.filter((candidate) => candidate !== id));
    announce(SCENARIO_DELETED_MESSAGE, 'polite');
    setFocusRequest((request) => request + 1);
    closeDialog();
  };

  const handleCompareChange = (scenario: Scenario, isSelected: boolean): void => {
    setSelectedIds((current) => {
      const others = current.filter((candidate) => candidate !== scenario.id);
      return isSelected ? [...others, scenario.id] : others;
    });
    announce(
      isSelected
        ? addedToComparisonMessage(scenario.name)
        : removedFromComparisonMessage(scenario.name),
      'polite'
    );
  };

  const renderCreateButton = (): ReactNode => (
    <Button
      variant="primary"
      {...{ [CREATE_BUTTON_ATTRIBUTE]: '' }}
      disabled={isAtLimit}
      aria-describedby={isAtLimit ? LIMIT_MESSAGE_ID : undefined}
      onClick={() => {
        setDialog({ kind: 'create' });
      }}
    >
      <Plus size={16} aria-hidden="true" />
      {CREATE_SCENARIO_LABEL}
    </Button>
  );

  const renaming =
    dialog?.kind === 'rename' ? scenarios.find((scenario) => scenario.id === dialog.id) : undefined;
  const deleting =
    dialog?.kind === 'delete' ? scenarios.find((scenario) => scenario.id === dialog.id) : undefined;

  return (
    <div ref={pageRef} className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeading title={SCENARIOS_PAGE_TITLE} />
        {scenarios.length > 0 && renderCreateButton()}
      </div>
      <p className="text-ink-muted">{SCENARIOS_HINT}</p>
      <Disclaimer />
      {isAtLimit && (
        <p id={LIMIT_MESSAGE_ID} className="font-medium text-danger">
          {SCENARIO_LIMIT_MESSAGE}
        </p>
      )}
      <Section title={SAVED_SCENARIOS_HEADING}>
        {scenarios.length === 0 ? (
          <EmptyState title={NO_SCENARIOS_MESSAGE} action={renderCreateButton()}>
            {NO_SCENARIOS_HINT}
          </EmptyState>
        ) : (
          <>
            {!comparisons.ok && (
              <p className="font-medium text-danger">{COMPARISON_UNAVAILABLE_NOTICE}</p>
            )}
            <ScenarioList
              scenarios={sorted}
              results={comparisons.ok ? comparisons.value.byScenarioId : null}
              selectedIds={selectedIds}
              onCompareChange={handleCompareChange}
              onOpenInSimulator={(id) => {
                service.openInSimulator(id);
              }}
              onRename={(id) => {
                setDialog({ kind: 'rename', id });
              }}
              onDelete={(id) => {
                setDialog({ kind: 'delete', id });
              }}
            />
          </>
        )}
      </Section>
      <Section title={COMPARE_HEADING}>
        <ComparisonView
          hasScenarios={scenarios.length > 0}
          selected={selected}
          comparisons={comparisons}
          createAction={renderCreateButton()}
        />
      </Section>
      {dialog?.kind === 'create' && (
        <CreateScenarioDialog onSubmit={handleCreate} onCancel={closeDialog} />
      )}
      {renaming !== undefined && (
        <RenameScenarioDialog
          scenario={renaming}
          onSubmit={(name) => handleRename(renaming.id, name)}
          onCancel={closeDialog}
        />
      )}
      {deleting !== undefined && (
        <DeleteScenarioDialog
          scenario={deleting}
          onConfirm={() => {
            handleConfirmDelete(deleting.id);
          }}
          onCancel={closeDialog}
        />
      )}
    </div>
  );
}
