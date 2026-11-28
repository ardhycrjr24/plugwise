import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ActionResult } from '@/app/hooks';
import { useRegisterUnsavedChanges } from '@/app/unsaved-changes';
import { Button } from '@/components/shared/button';
import { FIELD_CONTROL_CLASS } from '@/components/shared/field-styles';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import type { Scenario } from '@/domain/models/scenario';
import type { FieldErrors } from '@/domain/models/validation-result';
import { RENAME_DIALOG_SUBMIT_LABEL, RENAME_DIALOG_TITLE } from '@/pages/scenarios-messages';
import { SCENARIO_NAME_LABEL } from '@/pages/simulator-messages';

export interface RenameScenarioDialogProps {
  scenario: Scenario;
  /** Renames the Scenario. The caller closes the dialog after an `ok` result. */
  onSubmit: (name: string) => ActionResult;
  onCancel: () => void;
}

/** Edits only the Scenario `name` (17.4, 17.9). */
export function RenameScenarioDialog({ scenario, onSubmit, onCancel }: RenameScenarioDialogProps) {
  const [name, setName] = useState(scenario.name);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const hasSubmittedRef = useRef(false);
  useRegisterUnsavedChanges(name !== scenario.name);
  useEffect(() => {
    if (submitAttempt === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [submitAttempt]);
  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (hasSubmittedRef.current) return;
    const result = onSubmit(name);
    if (result.ok) {
      hasSubmittedRef.current = true;
    } else if (result.reason === 'validation') {
      setErrors(result.errors);
      setSubmitAttempt((attempt) => attempt + 1);
    }
  };
  return (
    <Modal title={RENAME_DIALOG_TITLE} onCancel={onCancel}>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label={SCENARIO_NAME_LABEL} isRequired error={errors.name}>
          {(controlProps) => (
            <input
              {...controlProps}
              type="text"
              required
              autoComplete="off"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              className={FIELD_CONTROL_CLASS}
            />
          )}
        </FormField>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="primary">
            {RENAME_DIALOG_SUBMIT_LABEL}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
