import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { SaveSettingsResult } from '@/app/hooks';
import { useRegisterUnsavedChanges } from '@/app/unsaved-changes';
import { Button } from '@/components/shared/button';
import { DecimalInput } from '@/components/shared/decimal-input';
import { FormField } from '@/components/shared/form-field';
import { IntegerInput } from '@/components/shared/integer-input';
import { SelectInput } from '@/components/shared/select-input';
import { SUPPORTED_CURRENCY } from '@/domain/models/limits';
import type { ElectricitySettings, SettingsDraft } from '@/domain/models/settings';
import type { FieldErrors } from '@/domain/models/validation-result';
import { validateSettingsDraft } from '@/domain/validation';
import { SETTINGS_SAVED_MESSAGE, billingPeriodTooShortMessage } from '@/pages/settings-messages';
import { TariffStatus } from './tariff-status';

const TARIFF_HEADING = 'Electricity tariff';
const CURRENCY_OPTIONS = [{ value: SUPPORTED_CURRENCY, label: 'IDR (Rp)' }] as const;

export interface SettingsFormProps {
  /** The stored settings. The form prefills from them and never edits them directly (7.1, 7.9). */
  settings: ElectricitySettings;
  /** Saves the draft through the Settings service; the caller announces the outcome. */
  onSubmit: (draft: SettingsDraft) => SaveSettingsResult;
}

type DraftField = keyof SettingsDraft;

function toDraft(settings: ElectricitySettings): SettingsDraft {
  return {
    tariffPerKwh: String(settings.tariffPerKwh),
    currency: settings.currency,
    billingPeriodDays: String(settings.billingPeriodDays),
  };
}

function draftKey(draft: SettingsDraft): string {
  return `${draft.tariffPerKwh}\u0000${draft.currency}\u0000${draft.billingPeriodDays}`;
}

export function SettingsForm({ settings, onSubmit }: SettingsFormProps) {
  const baseline = toDraft(settings);
  const baselineKey = draftKey(baseline);
  const [draft, setDraft] = useState(baseline);
  const [seenBaselineKey, setSeenBaselineKey] = useState(baselineKey);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [isSaved, setIsSaved] = useState(false);
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const savedDraftKeyRef = useRef<string | null>(null);

  // The stored values changed (own save, import, reset, another tab): the draft would no longer be
  // prefilled from what is stored (7.1), so it starts over from the stored values.
  if (seenBaselineKey !== baselineKey) {
    setSeenBaselineKey(baselineKey);
    setDraft(baseline);
    setErrors({});
  }

  const currentKey = draftKey(draft);
  useRegisterUnsavedChanges(currentKey !== baselineKey);

  useEffect(() => {
    if (submitAttempt === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [submitAttempt]);

  const handleChange = (field: DraftField, value: string): void => {
    const next = { ...draft, [field]: value };
    setDraft(next);
    setIsSaved(false);
    if (errors[field] === undefined) return;
    // 8.9: only a field that shows an error is re-validated while typing.
    const message = validateSettingsDraft(next).errors[field];
    const { [field]: _removed, ...rest } = errors;
    setErrors(message === undefined ? rest : { ...rest, [field]: message });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    // A repeated submit of the draft that was just saved is ignored (double submit). It must also
    // equal the stored values: a reset or an import can restore other values and the same text
    // typed again is then a new save.
    if (savedDraftKeyRef.current === currentKey && currentKey === baselineKey) {
      setIsSaved(true);
      return;
    }
    const result = onSubmit(draft);
    if (result.ok) {
      savedDraftKeyRef.current = currentKey;
      setErrors({});
      setIsSaved(true);
      return;
    }
    setIsSaved(false);
    if (result.reason === 'validation') {
      setErrors(result.errors);
    } else if (result.reason === 'billingPeriodTooShort') {
      setErrors({ billingPeriodDays: billingPeriodTooShortMessage(result.affected) });
    } else {
      return;
    }
    setSubmitAttempt((attempt) => attempt + 1);
  };

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="card flex min-w-0 flex-col gap-4"
    >
      <h2 className="text-xl font-semibold">{TARIFF_HEADING}</h2>
      <FormField
        label="Tariff (Rp per kWh)"
        isRequired
        helpText={<TariffStatus settings={settings} />}
        error={errors.tariffPerKwh}
      >
        {(controlProps) => (
          <DecimalInput
            {...controlProps}
            required
            value={draft.tariffPerKwh}
            onValueChange={(value) => {
              handleChange('tariffPerKwh', value);
            }}
          />
        )}
      </FormField>
      <FormField label="Currency" isRequired error={errors.currency}>
        {(controlProps) => (
          <SelectInput
            {...controlProps}
            required
            value={draft.currency}
            options={CURRENCY_OPTIONS}
            onValueChange={(value) => {
              handleChange('currency', value);
            }}
          />
        )}
      </FormField>
      <FormField label="Billing period (days)" isRequired error={errors.billingPeriodDays}>
        {(controlProps) => (
          <IntegerInput
            {...controlProps}
            required
            value={draft.billingPeriodDays}
            onValueChange={(value) => {
              handleChange('billingPeriodDays', value);
            }}
          />
        )}
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary">
          Save settings
        </Button>
        {isSaved && (
          <p className="text-success flex items-center gap-1 font-medium">
            <CheckCircle2 size={16} aria-hidden="true" />
            {SETTINGS_SAVED_MESSAGE}
          </p>
        )}
      </div>
    </form>
  );
}
