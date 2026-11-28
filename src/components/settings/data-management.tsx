import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import {
  useDataManagementService,
  useExportData,
  useSessionLocked,
  type ImportRejection,
} from '@/app/hooks';
import { useRegisterUnsavedChanges } from '@/app/unsaved-changes';
import { Banner } from '@/components/shared/banner';
import { Button } from '@/components/shared/button';
import { FormField } from '@/components/shared/form-field';
import type { PersistedData } from '@/domain/models/data-set';
import { useAnnouncer } from '@/hooks/use-announcer';
import {
  EXPORT_BUTTON_LABEL,
  EXPORT_FAILED_MESSAGE,
  EXPORT_UNAVAILABLE_MESSAGE,
  IMPORT_FIELD_LABEL,
  IMPORT_HELP_TEXT,
  RESET_BUTTON_LABEL,
  RESET_SUCCESS_MESSAGE,
  YOUR_DATA_HEADING,
  exportSuccessMessage,
  importIssueText,
  importSuccessMessage,
  moreImportIssuesText,
  withLockedNotice,
} from '@/pages/settings-messages';
import { ImportConfirmDialog } from './import-confirm-dialog';
import { ResetConfirmDialog } from './reset-confirm-dialog';

export interface DataManagementProps {
  /** Called after a confirmed reset, once the dialog has closed (focus goes to the heading, DP-18). */
  onResetCompleted: () => void;
}

interface StatusMessage {
  tone: 'success' | 'error';
  text: string;
}

function ImportIssueList({ rejection }: { rejection: ImportRejection }) {
  return (
    <>
      <p className="font-medium">{rejection.summary}</p>
      {rejection.issues.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm">
          {rejection.issues.map(({ path, message }) => (
            <li key={path}>{importIssueText(path, message)}</li>
          ))}
        </ul>
      )}
      {rejection.hiddenIssueCount > 0 && (
        <p className="mt-1 text-sm">{moreImportIssuesText(rejection.hiddenIssueCount)}</p>
      )}
      <p className="mt-2 text-sm">Your data was not changed.</p>
    </>
  );
}

/**
 * Settings → Your data: export (22), import (23, 24) and reset to Demo_Data (26). Works the same in
 * a Session_Lock except for the extra texts of 21.11 (D-26).
 */
export function DataManagement({ onResetCompleted }: DataManagementProps) {
  const isSessionLocked = useSessionLocked();
  const { canExport, exportData } = useExportData();
  const service = useDataManagementService();
  const announce = useAnnouncer();
  const headingId = useId();
  const importErrorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const readRequest = useRef(0);
  const handledResetCompletions = useRef(0);
  const [pendingImport, setPendingImport] = useState<PersistedData | null>(null);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [rejection, setRejection] = useState<ImportRejection | null>(null);
  const [dialogExportMessage, setDialogExportMessage] = useState<string | null>(null);
  const [resetCompletions, setResetCompletions] = useState(0);

  // A pending import waiting for confirmation is an Unsaved_Change (design §6.5, source 6).
  useRegisterUnsavedChanges(pendingImport !== null);

  useEffect(() => {
    if (resetCompletions === 0 || handledResetCompletions.current === resetCompletions) return;
    handledResetCompletions.current = resetCompletions;
    // The closing dialog returns focus to the Reset button in a microtask queued earlier in the
    // same commit; this one runs after it, so the heading keeps focus (DP-18).
    queueMicrotask(onResetCompleted);
  }, [resetCompletions, onResetCompleted]);

  const clearFileInput = (): void => {
    if (inputRef.current !== null) inputRef.current.value = '';
  };

  /** Exports and announces; returns the message that was announced. */
  const runExport = (): StatusMessage => {
    const outcome = exportData();
    if (outcome.ok) {
      const text = exportSuccessMessage(outcome.fileName);
      announce(text, 'polite');
      return { tone: 'success', text };
    }
    announce(EXPORT_FAILED_MESSAGE, 'assertive');
    return { tone: 'error', text: EXPORT_FAILED_MESSAGE };
  };

  const handleExport = (): void => {
    setRejection(null);
    setStatus(runExport());
  };

  const handleExportFirst = (): void => {
    setDialogExportMessage(runExport().text);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    if (file === undefined) return;
    readRequest.current += 1;
    const request = readRequest.current;
    setStatus(null);
    setRejection(null);
    void service.prepareImport(file).then((outcome) => {
      // A later selection supersedes this one.
      if (request !== readRequest.current) return;
      if (outcome.ok) {
        setDialogExportMessage(null);
        setPendingImport(outcome.data);
        return;
      }
      setRejection(outcome);
      announce(outcome.summary, 'assertive');
      clearFileInput();
    });
  };

  const handleCancelImport = (): void => {
    setPendingImport(null);
    setDialogExportMessage(null);
    clearFileInput();
  };

  const handleConfirmImport = (): void => {
    if (pendingImport === null) return;
    if (!service.applyImport(pendingImport)) return;
    const text = withLockedNotice(
      importSuccessMessage(pendingImport.appliances.length, pendingImport.scenarios.length),
      isSessionLocked
    );
    setStatus({ tone: 'success', text });
    announce(text, 'polite');
    setPendingImport(null);
    setDialogExportMessage(null);
    clearFileInput();
  };

  const handleOpenReset = (): void => {
    setDialogExportMessage(null);
    setIsResetOpen(true);
  };

  const handleCancelReset = (): void => {
    setIsResetOpen(false);
    setDialogExportMessage(null);
  };

  const handleConfirmReset = (): void => {
    if (!service.resetToDemoData()) return;
    const text = withLockedNotice(RESET_SUCCESS_MESSAGE, isSessionLocked);
    setRejection(null);
    setStatus({ tone: 'success', text });
    announce(text, 'polite');
    setIsResetOpen(false);
    setDialogExportMessage(null);
    setResetCompletions((count) => count + 1);
  };

  const exportUnavailableId = `${headingId}-export-unavailable`;

  return (
    <section aria-labelledby={headingId} className="card flex max-w-xl flex-col gap-6">
      <h2 id={headingId} className="text-xl font-semibold">
        {YOUR_DATA_HEADING}
      </h2>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={handleExport}
            disabled={!canExport}
            aria-describedby={canExport ? undefined : exportUnavailableId}
          >
            {EXPORT_BUTTON_LABEL}
          </Button>
        </div>
        {!canExport && (
          <p id={exportUnavailableId} className="text-sm text-ink-muted">
            {EXPORT_UNAVAILABLE_MESSAGE}
          </p>
        )}
      </div>

      <FormField label={IMPORT_FIELD_LABEL} helpText={IMPORT_HELP_TEXT}>
        {({ 'aria-describedby': describedBy, id }) => (
          <input
            ref={inputRef}
            id={id}
            type="file"
            accept=".json,application/json"
            aria-describedby={
              rejection === null ? describedBy : `${describedBy ?? ''} ${importErrorId}`.trim()
            }
            aria-invalid={rejection === null ? undefined : true}
            onChange={handleFileChange}
            className="min-h-10 w-full rounded-md border border-line-strong bg-surface-2 px-3 py-2 text-ink file:mr-3 file:rounded-md file:border-0 file:bg-surface-1 file:px-3 file:py-1 file:text-ink"
          />
        )}
      </FormField>
      {rejection !== null && (
        <div id={importErrorId}>
          <Banner tone="error">
            <ImportIssueList rejection={rejection} />
          </Banner>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="destructive" onClick={handleOpenReset}>
            {RESET_BUTTON_LABEL}
          </Button>
        </div>
      </div>

      {status !== null && (
        <Banner tone={status.tone}>
          <p>{status.text}</p>
        </Banner>
      )}

      {pendingImport !== null && (
        <ImportConfirmDialog
          applianceCount={pendingImport.appliances.length}
          scenarioCount={pendingImport.scenarios.length}
          isSessionLocked={isSessionLocked}
          canExport={canExport}
          exportMessage={dialogExportMessage}
          onExportFirst={handleExportFirst}
          onConfirm={handleConfirmImport}
          onCancel={handleCancelImport}
        />
      )}
      {isResetOpen && (
        <ResetConfirmDialog
          isSessionLocked={isSessionLocked}
          canExport={canExport}
          exportMessage={dialogExportMessage}
          onExportFirst={handleExportFirst}
          onConfirm={handleConfirmReset}
          onCancel={handleCancelReset}
        />
      )}
    </section>
  );
}
