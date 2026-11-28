import { usePersistenceActions, type ReplaceOutcome } from '@/app/hooks';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';

export interface ReplaceSavedDataDialogProps {
  /**
   * Called for Cancel and Escape (no argument) and after the confirmed replace has run, whatever
   * its outcome (with that outcome, so the banner can report one that the state does not show).
   */
  onClose: (outcome?: ReplaceOutcome) => void;
}

/**
 * Confirmation_Dialog of "Replace saved data with this tab's version" (40.5). Cancel and Escape
 * close it without calling the controller. Confirming calls the controller once; every outcome
 * closes the dialog and the result is shown by the conflict banner and the persistence warning,
 * which read the controller state (a backup failure keeps the conflict and shows the 40.4 message).
 */
export function ReplaceSavedDataDialog({ onClose }: ReplaceSavedDataDialogProps) {
  const actions = usePersistenceActions();

  const handleConfirm = () => {
    // `null`: a repeated activation before the first result was rendered, which is ignored.
    const outcome = actions?.replaceSavedDataWithThisTab();
    if (outcome === null) return;
    onClose(outcome);
  };

  return (
    <ConfirmDialog
      title="Replace saved data with this tab's version?"
      message="The data saved by the other tab will be replaced and lost. This tab's version of your data will be saved instead."
      confirmLabel="Replace saved data"
      destructive
      onConfirm={handleConfirm}
      onCancel={() => {
        onClose();
      }}
    />
  );
}
