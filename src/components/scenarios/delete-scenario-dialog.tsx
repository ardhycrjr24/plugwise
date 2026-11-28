import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import type { Scenario } from '@/domain/models/scenario';
import { DELETE_DIALOG_CONFIRM_LABEL, DELETE_DIALOG_TITLE } from '@/pages/scenarios-messages';

export interface DeleteScenarioDialogProps {
  scenario: Scenario;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Destructive confirmation naming the Scenario; initial focus is on Cancel (17.5, 17.11). */
export function DeleteScenarioDialog({ scenario, onConfirm, onCancel }: DeleteScenarioDialogProps) {
  return (
    <ConfirmDialog
      title={DELETE_DIALOG_TITLE}
      destructive
      confirmLabel={DELETE_DIALOG_CONFIRM_LABEL}
      message={
        <p>
          Delete <strong>{scenario.name}</strong>? This cannot be undone. Your baseline and other
          scenarios are not changed.
        </p>
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
