import { memo, useState, type FocusEvent } from 'react';
import { Checkbox } from '@/components/shared/checkbox';
import { DecimalInput } from '@/components/shared/decimal-input';
import { DisplayValue } from '@/components/shared/display-value';
import { FormField } from '@/components/shared/form-field';
import { IntegerInput } from '@/components/shared/integer-input';
import { formatPower } from '@/domain/formatting/format';
import type { Appliance, ApplianceId } from '@/domain/models/appliance';
import type {
  ApplianceOverride,
  InvalidOverrideInput,
  OverridableNumericField,
} from '@/domain/models/scenario';
import { INCLUDE_IN_SIMULATION_LABEL } from '@/pages/simulator-messages';

export type RowInvalidInputs = Partial<Record<OverridableNumericField, InvalidOverrideInput>>;

export interface SimulatorRowProps {
  appliance: Appliance;
  /** This Appliance's Override in the Working_Scenario; the reducer keeps the reference stable. */
  override: ApplianceOverride | undefined;
  /** This Appliance's invalid inputs; used for the messages and, at mount, for the typed text. */
  invalid: RowInvalidInputs | undefined;
  /** Stable service callbacks, so a change elsewhere does not re-render this row. */
  onInputChange: (id: ApplianceId, field: OverridableNumericField, raw: string) => void;
  onIncludedChange: (id: ApplianceId, isIncluded: boolean) => void;
}

type Drafts = Record<OverridableNumericField, string>;

function initialDrafts(
  appliance: Appliance,
  override: ApplianceOverride | undefined,
  invalid: RowInvalidInputs | undefined
): Drafts {
  const textOf = (field: OverridableNumericField): string =>
    invalid?.[field]?.raw ?? String(override?.[field] ?? appliance[field]);
  return {
    hoursPerDay: textOf('hoursPerDay'),
    daysPerPeriod: textOf('daysPerPeriod'),
    quantity: textOf('quantity'),
  };
}

const CELL_CLASS = 'px-2 py-2 align-top md:px-3';
// Without a floor the table's content-minimum layout leaves about 20 px of text width, which
// clips valid values such as "7,5" or "23,75" (16 px text plus the shared 12 px field padding).
// `scroll-m-2` keeps the 4 px focus ring inside the scroll region when focus scrolls the input in.
const DECIMAL_INPUT_CLASS = 'min-w-20 scroll-m-2';
const INTEGER_INPUT_CLASS = 'min-w-16 scroll-m-2';

// Chromium leaves a control that is only partly inside the horizontal scroll region where it is,
// so its focus ring is cut off (seen on the checkbox at 320 px; WebKit also leaves inputs partly hidden). `nearest` scrolls only when needed.
function revealFocusedControl(event: FocusEvent<HTMLInputElement>): void {
  const control = event.currentTarget;
  if (typeof control.scrollIntoView === 'function') {
    control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

interface FieldCellProps {
  applianceName: string;
  label: string;
  field: OverridableNumericField;
  kind: 'decimal' | 'integer';
  value: string;
  error: string | undefined;
  onChange: (field: OverridableNumericField, raw: string) => void;
}

function FieldCell({ applianceName, label, field, kind, value, error, onChange }: FieldCellProps) {
  const handleChange = (raw: string): void => {
    onChange(field, raw);
  };
  return (
    <td className={CELL_CLASS}>
      <FormField label={label} error={error}>
        {(controlProps) =>
          kind === 'decimal' ? (
            <DecimalInput
              {...controlProps}
              className={DECIMAL_INPUT_CLASS}
              onFocus={revealFocusedControl}
              aria-label={`${label}: ${applianceName}`}
              value={value}
              onValueChange={handleChange}
            />
          ) : (
            <IntegerInput
              {...controlProps}
              className={INTEGER_INPUT_CLASS}
              onFocus={revealFocusedControl}
              aria-label={`${label}: ${applianceName}`}
              value={value}
              onValueChange={handleChange}
            />
          )
        }
      </FormField>
    </td>
  );
}

/**
 * One Appliance in the Simulator (15.2, 15.14): name and power as read-only text, three override
 * inputs that start at the Baseline value, and the include checkbox. The typed text lives here and
 * is re-created when the parent changes this row's key (`resetCounter`, §5.6). Memoized so typing
 * in one row does not re-render the others.
 */
export const SimulatorRow = memo(function SimulatorRow({
  appliance,
  override,
  invalid,
  onInputChange,
  onIncludedChange,
}: SimulatorRowProps) {
  const [drafts, setDrafts] = useState(() => initialDrafts(appliance, override, invalid));
  const { id, name } = appliance;
  const handleChange = (field: OverridableNumericField, raw: string): void => {
    setDrafts((current) => ({ ...current, [field]: raw }));
    onInputChange(id, field, raw);
  };
  return (
    <tr className="border-t border-line">
      <th
        scope="row"
        className="max-w-56 px-2 py-2 text-left md:px-3 align-top font-medium break-words"
      >
        {name}
      </th>
      <td className={`${CELL_CLASS} text-right`}>
        <DisplayValue value={formatPower(appliance.powerWatts)} />
      </td>
      <FieldCell
        applianceName={name}
        label="Hours per day"
        field="hoursPerDay"
        kind="decimal"
        value={drafts.hoursPerDay}
        error={invalid?.hoursPerDay?.message}
        onChange={handleChange}
      />
      <FieldCell
        applianceName={name}
        label="Days per period"
        field="daysPerPeriod"
        kind="integer"
        value={drafts.daysPerPeriod}
        error={invalid?.daysPerPeriod?.message}
        onChange={handleChange}
      />
      <FieldCell
        applianceName={name}
        label="Quantity"
        field="quantity"
        kind="integer"
        value={drafts.quantity}
        error={invalid?.quantity?.message}
        onChange={handleChange}
      />
      <td className={CELL_CLASS}>
        <Checkbox
          label={INCLUDE_IN_SIMULATION_LABEL}
          aria-label={`${INCLUDE_IN_SIMULATION_LABEL}: ${name}`}
          checked={override?.isExcluded !== true}
          onFocus={revealFocusedControl}
          onCheckedChange={(isIncluded) => {
            onIncludedChange(id, isIncluded);
          }}
        />
      </td>
    </tr>
  );
});
