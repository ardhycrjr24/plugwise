import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ActionResult } from '@/app/hooks';
import { Button } from '@/components/shared/button';
import { FIELD_CONTROL_CLASS } from '@/components/shared/field-styles';
import { FormField } from '@/components/shared/form-field';
import { Modal } from '@/components/shared/modal';
import type { FieldErrors } from '@/domain/models/validation-result';
import type { ScenarioMetaDraft } from '@/domain/validation';
import {
  SAVE_DIALOG_SUBMIT_LABEL,
  SAVE_DIALOG_TITLE,
  SCENARIO_DESCRIPTION_LABEL,
  SCENARIO_NAME_LABEL,
} from '@/pages/simulator-messages';

export interface SaveScenarioDialogProps {
  /** Saves the Working_Scenario. The caller closes the dialog after an `ok` result. */
  onSubmit: (meta: ScenarioMetaDraft) => ActionResult;
  onCancel: () => void;
}

/** Name and optional description for "Save as new scenario" (15.8, 15.13, 17.2, 17.13). */
export function SaveScenarioDialog({ onSubmit, onCancel }: SaveScenarioDialogProps) {
  const [draft, setDraft] = useState<ScenarioMetaDraft>({ name: '', description: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const hasSubmittedRef = useRef(false);
  useEffect(() => {
    if (submitAttempt === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [submitAttempt]);
  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (hasSubmittedRef.current) return;
    const result = onSubmit(draft);
    if (result.ok) {
      hasSubmittedRef.current = true;
      return;
    }
    if (result.reason === 'validation') {
      // `simulator` is the service's refusal (invalid inputs or no comparison), not a field error.
      const { simulator, ...fieldErrors } = result.errors;
      setErrors(fieldErrors);
      setFormMessage(simulator ?? null);
      setSubmitAttempt((attempt) => attempt + 1);
    } else if (result.reason === 'limit') {
      setErrors({});
      setFormMessage(result.message);
    }
  };
  return (
    <Modal title={SAVE_DIALOG_TITLE} onCancel={onCancel}>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label={SCENARIO_NAME_LABEL} isRequired error={errors.name}>
          {(controlProps) => (
            <input
              {...controlProps}
              type="text"
              required
              autoComplete="off"
              value={draft.name}
              onChange={(event) => {
                setDraft({ ...draft, name: event.target.value });
              }}
              className={FIELD_CONTROL_CLASS}
            />
          )}
        </FormField>
        <FormField label={SCENARIO_DESCRIPTION_LABEL} error={errors.description}>
          {(controlProps) => (
            <textarea
              {...controlProps}
              rows={3}
              value={draft.description}
              onChange={(event) => {
                setDraft({ ...draft, description: event.target.value });
              }}
              className={FIELD_CONTROL_CLASS}
            />
          )}
        </FormField>
        {formMessage !== null && (
          <p role="alert" className="font-medium text-danger">
            {formMessage}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="primary">
            {SAVE_DIALOG_SUBMIT_LABEL}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
