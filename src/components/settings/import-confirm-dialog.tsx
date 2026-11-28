import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import {
  EXPORT_FIRST_LABEL,
  IMPORT_CONFIRM_LABEL,
  IMPORT_DIALOG_TITLE,
  LOCKED_RESULT_NOT_SAVED_MESSAGE,
  importContentsText,
} from '@/pages/settings-messages';
import { Button } from '@/components/shared/button';

export interface ImportConfirmDialogProps {
  applianceCount: number;
  scenarioCount: number;
  /** True in a Session_Lock (21.11(iii)). */
  isSessionLocked: boolean;
  /** False while the current data cannot be exported (D-26). */
  canExport: boolean;
  /** "Export current data first" (24.5): the dialog stays open. */
  onExportFirst: () => void;
  /** Result of the last "Export current data first" activation, shown inside the dialog. */
  exportMessage?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation for a valid import file (24.1, 24.4, 24.5). Initial focus is on Cancel. */
export function ImportConfirmDialog({
  applianceCount,
  scenarioCount,
  isSessionLocked,
  canExport,
  onExportFirst,
  exportMessage = null,
  onConfirm,
  onCancel,
}: ImportConfirmDialogProps) {
  return (
    <ConfirmDialog
      title={IMPORT_DIALOG_TITLE}
      destructive
      confirmLabel={IMPORT_CONFIRM_LABEL}
      message={
        <>
          <p>
            This replaces all your current appliances, settings and scenarios with the contents of
            the file: {importContentsText(applianceCount, scenarioCount)}. Any unsaved simulation is
            discarded. This cannot be undone.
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
