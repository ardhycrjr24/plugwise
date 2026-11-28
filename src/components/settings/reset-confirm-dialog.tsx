import { Button } from '@/components/shared/button';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import {
  EXPORT_FIRST_LABEL,
  LOCKED_RESULT_NOT_SAVED_MESSAGE,
  RESET_CONFIRM_LABEL,
  RESET_DIALOG_TITLE,
} from '@/pages/settings-messages';

export interface ResetConfirmDialogProps {
  /** True in a Session_Lock (21.11(iii)). */
  isSessionLocked: boolean;
  /** False while the current data cannot be exported (D-26). */
  canExport: boolean;
  /** "Export current data first" (26.6): the dialog stays open. */
  onExportFirst: () => void;
  /** Result of the last "Export current data first" activation, shown inside the dialog. */
  exportMessage?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation for the reset to Demo_Data (26.1, 26.5, 26.6). Initial focus is on Cancel. */
export function ResetConfirmDialog({
  isSessionLocked,
  canExport,
  onExportFirst,
  exportMessage = null,
  onConfirm,
  onCancel,
}: ResetConfirmDialogProps) {
  return (
    <ConfirmDialog
      title={RESET_DIALOG_TITLE}
      destructive
      confirmLabel={RESET_CONFIRM_LABEL}
      message={
        <>
          <p>
            This replaces all your current appliances, settings and scenarios with Demo Data. Any
            unsaved simulation is discarded. This cannot be undone.
          </p>
          {isSessionLocked && <p className="mt-2">{LOCKED_RESULT_NOT_SAVED_MESSAGE}</p>}
          {exportMessage !== null && <p className="mt-2 font-medium text-ink">{exportMessage}</p>}
        </>
      }
      extraAction={
        <Button onClick={onExportFirst} disabled={!canExport}>
          {EXPORT_FIRST_LABEL}
        </Button>
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
