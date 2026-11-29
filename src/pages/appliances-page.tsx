import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  useApplianceService,
  useAppliances,
  useBaselineSummary,
  useIsDemoData,
  useSettings,
  APPLIANCE_LIMIT_MESSAGE,
  type ActionResult,
} from '@/app/hooks';
import { ApplianceFormDialog } from '@/components/appliances/appliance-form-dialog';
import { ApplianceList } from '@/components/appliances/appliance-list';
import { EDIT_BUTTON_ATTRIBUTE } from '@/components/appliances/appliance-row';
import { DeleteApplianceDialog } from '@/components/appliances/delete-appliance-dialog';
import { FormulaReveal } from '@/components/appliances/formula-reveal';
import { PAGE_STACK_CLASSES } from '@/components/layout/page-container';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/shared/button';
import { NoticePanel } from '@/components/shared/notice-panel';
import { DemoDataLabel } from '@/components/shared/demo-data-label';
import { EmptyState } from '@/components/shared/empty-state';
import { MAX_APPLIANCES } from '@/domain/models/limits';
import type { ApplianceDraft, ApplianceId } from '@/domain/models/appliance';
import type { ApplianceEstimate } from '@/domain/models/calculation';
import {
  APPLIANCES_PAGE_TITLE,
  APPLIANCE_ADDED_MESSAGE,
  APPLIANCE_DELETED_MESSAGE,
  APPLIANCE_DUPLICATED_MESSAGE,
  APPLIANCE_NOT_FOUND_MESSAGE,
  APPLIANCE_UPDATED_MESSAGE,
  fieldsNeedAttentionMessage,
} from './appliances-messages';
import { useAnnouncer } from '@/hooks/use-announcer';
import { useDocumentTitle } from '@/hooks/use-document-title';

const ADD_BUTTON_ATTRIBUTE = 'data-add-appliance';
const NO_ESTIMATES: ReadonlyMap<ApplianceId, ApplianceEstimate> = new Map();

type DialogState =
  { kind: 'add' } | { kind: 'edit'; id: ApplianceId } | { kind: 'delete'; id: ApplianceId };

type FocusTarget = { kind: 'edit'; id: ApplianceId } | { kind: 'add' };

export function AppliancesPage() {
  useDocumentTitle(`${APPLIANCES_PAGE_TITLE} — PlugWise`);
  const appliances = useAppliances();
  const settings = useSettings();
  const isDemoData = useIsDemoData();
  const summary = useBaselineSummary();
  const service = useApplianceService();
  const announce = useAnnouncer();
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const pendingFocusRef = useRef<FocusTarget | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  const estimates = useMemo(
    () =>
      summary.ok
        ? new Map(summary.value.ranking.map((estimate) => [estimate.applianceId, estimate]))
        : NO_ESTIMATES,
    [summary]
  );

  // After a confirmed delete the row that held focus is gone. The dialog's own focus return runs
  // in a microtask, so this queues behind it and has the last word (3.7, DP-21).
  useEffect(() => {
    const target = pendingFocusRef.current;
    if (target === null) return;
    pendingFocusRef.current = null;
    queueMicrotask(() => {
      const page = pageRef.current;
      if (page === null) return;
      const element =
        target.kind === 'add'
          ? page.querySelector<HTMLElement>(`[${ADD_BUTTON_ATTRIBUTE}]`)
          : Array.from(page.querySelectorAll<HTMLElement>(`[${EDIT_BUTTON_ATTRIBUTE}]`)).find(
              (candidate) => candidate.getAttribute(EDIT_BUTTON_ATTRIBUTE) === target.id
            );
      element?.focus();
    });
  }, [focusRequest]);

  const isAtLimit = appliances.length >= MAX_APPLIANCES;
  const closeDialog = (): void => {
    setDialog(null);
  };

  const handleSubmit = (draft: ApplianceDraft): ActionResult => {
    const result =
      dialog?.kind === 'edit'
        ? service.updateAppliance(dialog.id, draft)
        : service.addAppliance(draft);
    if (result.ok) {
      announce(
        dialog?.kind === 'edit' ? APPLIANCE_UPDATED_MESSAGE : APPLIANCE_ADDED_MESSAGE,
        'polite'
      );
      closeDialog();
    } else if (result.reason === 'validation') {
      announce(fieldsNeedAttentionMessage(Object.keys(result.errors).length), 'assertive');
    } else if (result.reason === 'limit') {
      announce(result.message, 'assertive');
    } else {
      announce(APPLIANCE_NOT_FOUND_MESSAGE, 'assertive');
      closeDialog();
    }
    return result;
  };

  const handleDuplicate = (id: ApplianceId): void => {
    const result = service.duplicateAppliance(id);
    if (result.ok) {
      announce(APPLIANCE_DUPLICATED_MESSAGE, 'polite');
    } else if (result.reason === 'limit') {
      announce(result.message, 'assertive');
    } else if (result.reason === 'notFound') {
      announce(APPLIANCE_NOT_FOUND_MESSAGE, 'assertive');
    }
  };

  const handleConfirmDelete = (id: ApplianceId): void => {
    const index = appliances.findIndex((appliance) => appliance.id === id);
    const neighbour = appliances[index + 1] ?? appliances[index - 1];
    service.deleteAppliance(id);
    announce(APPLIANCE_DELETED_MESSAGE, 'polite');
    pendingFocusRef.current =
      neighbour === undefined ? { kind: 'add' } : { kind: 'edit', id: neighbour.id };
    setFocusRequest((request) => request + 1);
    closeDialog();
  };

  const addButton = (
    <Button
      variant="primary"
      {...{ [ADD_BUTTON_ATTRIBUTE]: '' }}
      disabled={isAtLimit}
      aria-describedby={isAtLimit ? 'appliance-limit-message' : undefined}
      onClick={() => {
        setDialog({ kind: 'add' });
      }}
    >
      <Plus size={16} aria-hidden="true" />
      Add appliance
    </Button>
  );

  const editing =
    dialog?.kind === 'edit'
      ? appliances.find((appliance) => appliance.id === dialog.id)
      : undefined;
  const deleting =
    dialog?.kind === 'delete'
      ? appliances.find((appliance) => appliance.id === dialog.id)
      : undefined;

  return (
    <div ref={pageRef} className={PAGE_STACK_CLASSES}>
      <PageHeader
        title={APPLIANCES_PAGE_TITLE}
        actions={appliances.length > 0 ? addButton : undefined}
      />
      {isDemoData && (
        <NoticePanel>
          <DemoDataLabel />
        </NoticePanel>
      )}
      {isAtLimit && (
        <p id="appliance-limit-message" className="font-medium text-danger">
          {APPLIANCE_LIMIT_MESSAGE}
        </p>
      )}
      {appliances.length === 0 ? (
        <EmptyState title="No appliances are registered." action={addButton}>
          Add an appliance to see its estimated energy use and cost.
        </EmptyState>
      ) : (
        <ApplianceList
          appliances={appliances}
          estimates={estimates}
          isDuplicateBlocked={isAtLimit}
          onEdit={(id) => {
            setDialog({ kind: 'edit', id });
          }}
          onDuplicate={handleDuplicate}
          onDelete={(id) => {
            setDialog({ kind: 'delete', id });
          }}
        />
      )}
      <FormulaReveal />
      {dialog?.kind === 'add' && (
        <ApplianceFormDialog
          appliance={null}
          billingPeriodDays={settings.billingPeriodDays}
          onSubmit={handleSubmit}
          onCancel={closeDialog}
        />
      )}
      {editing !== undefined && (
        <ApplianceFormDialog
          appliance={editing}
          billingPeriodDays={settings.billingPeriodDays}
          onSubmit={handleSubmit}
          onCancel={closeDialog}
        />
      )}
      {deleting !== undefined && (
        <DeleteApplianceDialog
          appliance={deleting}
          scenarioCount={service.countScenariosReferencing(deleting.id)}
          onConfirm={() => {
            handleConfirmDelete(deleting.id);
          }}
          onCancel={closeDialog}
        />
      )}
    </div>
  );
}
