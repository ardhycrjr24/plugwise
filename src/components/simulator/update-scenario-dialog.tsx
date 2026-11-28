import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { UPDATE_DIALOG_CONFIRM_LABEL, UPDATE_DIALOG_TITLE } from '@/pages/simulator-messages';

export interface UpdateScenarioDialogProps {
  scenarioName: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation that names the Scenario and says its saved changes will be replaced (15.16). */
export function UpdateScenarioDialog({
  scenarioName,
  onConfirm,
  onCancel,
}: UpdateScenarioDialogProps) {
  return (
    <ConfirmDialog
      title={UPDATE_DIALOG_TITLE}
      confirmLabel={UPDATE_DIALOG_CONFIRM_LABEL}
      message={
        <p>
          The saved changes of the scenario <strong>{scenarioName}</strong> will be replaced with
          the current simulation. Its name and description stay the same.
        </p>
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
