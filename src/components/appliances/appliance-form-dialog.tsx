import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ActionResult } from '@/app/hooks';
import { Button } from '@/components/shared/button';
import { DecimalInput } from '@/components/shared/decimal-input';
import { FormField } from '@/components/shared/form-field';
import { IntegerInput } from '@/components/shared/integer-input';
import { Modal } from '@/components/shared/modal';
import { SelectInput } from '@/components/shared/select-input';
import { FIELD_CONTROL_CLASS } from '@/components/shared/field-styles';
import { APPLIANCE_CATEGORIES } from '@/domain/models/appliance';
import type { Appliance, ApplianceDraft } from '@/domain/models/appliance';
import type { FieldErrors } from '@/domain/models/validation-result';
import { validateApplianceDraft } from '@/domain/validation';

/** Text shown next to the power input (12.3). */
export const NOMINAL_POWER_HELP_TEXT =
  'Actual power draw may differ from the nominal rating, especially for variable-load or thermostatic appliances.';
/** Text of the empty first category option for a new Appliance (DP-35). */
export const CATEGORY_PROMPT = 'Choose a category';

const CATEGORY_OPTIONS = APPLIANCE_CATEGORIES.map((category) => ({
  value: category,
  label: category,
}));

type DraftField = keyof ApplianceDraft;

export interface ApplianceFormDialogProps {
  /** The Appliance being edited, or `null` to add a new one. */
  appliance: Appliance | null;
  /** `billingPeriodDays` stored when the form opens; prefills `daysPerPeriod` (1.2). */
  billingPeriodDays: number;
  /** Saves the draft. The caller closes the dialog after an `ok` result. */
  onSubmit: (draft: ApplianceDraft) => ActionResult;
  onCancel: () => void;
}

function createInitialDraft(
  appliance: Appliance | null,
  billingPeriodDays: number
): ApplianceDraft {
  if (appliance === null) {
    return {
      name: '',
      category: '',
      powerWatts: '',
      hoursPerDay: '',
      daysPerPeriod: String(billingPeriodDays),
      quantity: '1',
      description: '',
    };
  }
  return {
    name: appliance.name,
    category: appliance.category,
    powerWatts: String(appliance.powerWatts),
    hoursPerDay: String(appliance.hoursPerDay),
    daysPerPeriod: String(appliance.daysPerPeriod),
    quantity: String(appliance.quantity),
    description: appliance.description ?? '',
  };
}

export function ApplianceFormDialog({
  appliance,
  billingPeriodDays,
  onSubmit,
  onCancel,
}: ApplianceFormDialogProps) {
  const isEditing = appliance !== null;
  const [draft, setDraft] = useState(() => createInitialDraft(appliance, billingPeriodDays));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const hasSubmittedRef = useRef(false);

  useEffect(() => {
    if (submitAttempt === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [submitAttempt]);

  const handleChange = (field: DraftField, value: string): void => {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (errors[field] === undefined) return;
    // 6.13: only a field that shows an error is re-validated while typing.
    const checked = validateApplianceDraft(next, { billingPeriodDays });
    const { [field]: _removed, ...rest } = errors;
    const message = checked.errors[field];
    setErrors(message === undefined ? rest : { ...rest, [field]: message });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (hasSubmittedRef.current) return;
    const result = onSubmit(draft);
    if (result.ok) {
      hasSubmittedRef.current = true;
      return;
    }
    if (result.reason === 'validation') {
      setErrors(result.errors);
      setFormMessage(null);
      setSubmitAttempt((attempt) => attempt + 1);
    } else if (result.reason === 'limit') {
      setFormMessage(result.message);
    }
  };

  return (
    <Modal title={isEditing ? 'Edit appliance' : 'Add appliance'} onCancel={onCancel}>
      <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Name" isRequired error={errors.name}>
          {(controlProps) => (
            <input
              {...controlProps}
              type="text"
              required
              autoComplete="off"
              value={draft.name}
              onChange={(event) => {
                handleChange('name', event.target.value);
              }}
              className={FIELD_CONTROL_CLASS}
            />
          )}
        </FormField>
        <FormField label="Category" isRequired error={errors.category}>
          {(controlProps) => (
            <SelectInput
              {...controlProps}
              required
              value={draft.category}
              placeholder={isEditing ? undefined : CATEGORY_PROMPT}
              isPlaceholderHidden
              options={CATEGORY_OPTIONS}
              onValueChange={(value) => {
                handleChange('category', value);
              }}
            />
          )}
        </FormField>
        <FormField
          label="Power (W)"
          isRequired
          helpText={NOMINAL_POWER_HELP_TEXT}
          error={errors.powerWatts}
        >
          {(controlProps) => (
            <DecimalInput
              {...controlProps}
              required
              value={draft.powerWatts}
              onValueChange={(value) => {
                handleChange('powerWatts', value);
              }}
            />
          )}
        </FormField>
        <FormField label="Hours per day" isRequired error={errors.hoursPerDay}>
          {(controlProps) => (
            <DecimalInput
              {...controlProps}
              required
              value={draft.hoursPerDay}
              onValueChange={(value) => {
                handleChange('hoursPerDay', value);
              }}
            />
          )}
        </FormField>
        <FormField label="Days per billing period" isRequired error={errors.daysPerPeriod}>
          {(controlProps) => (
            <IntegerInput
              {...controlProps}
              required
              value={draft.daysPerPeriod}
              onValueChange={(value) => {
                handleChange('daysPerPeriod', value);
              }}
            />
          )}
        </FormField>
        <FormField label="Quantity" isRequired error={errors.quantity}>
          {(controlProps) => (
            <IntegerInput
              {...controlProps}
              required
              value={draft.quantity}
              onValueChange={(value) => {
                handleChange('quantity', value);
              }}
            />
          )}
        </FormField>
        <FormField label="Description (optional)" error={errors.description}>
          {(controlProps) => (
            <textarea
              {...controlProps}
              rows={3}
              value={draft.description}
              onChange={(event) => {
                handleChange('description', event.target.value);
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
            {isEditing ? 'Save changes' : 'Save appliance'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
