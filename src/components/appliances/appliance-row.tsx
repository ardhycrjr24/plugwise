import { Copy, Pencil, Trash2 } from 'lucide-react';
import { DisplayValue } from '@/components/shared/display-value';
import { Button } from '@/components/shared/button';
import { formatEnergy, formatCost } from '@/domain/formatting/format';
import type { Appliance, ApplianceId } from '@/domain/models/appliance';
import type { ApplianceEstimate } from '@/domain/models/calculation';

/** Marks the element the page focuses after a delete (design §11.3, DP-21). */
export const EDIT_BUTTON_ATTRIBUTE = 'data-appliance-edit';

export interface ApplianceRowProps {
  appliance: Appliance;
  /** `undefined` when the baseline could not be calculated; the row then shows "—". */
  estimate: ApplianceEstimate | undefined;
  /** True while 200 Appliances are stored (4.6). */
  isDuplicateBlocked: boolean;
  onEdit: (id: ApplianceId) => void;
  onDuplicate: (id: ApplianceId) => void;
  onDelete: (id: ApplianceId) => void;
}

export function ApplianceRow({
  appliance,
  estimate,
  isDuplicateBlocked,
  onEdit,
  onDuplicate,
  onDelete,
}: ApplianceRowProps) {
  const { id, name } = appliance;
  return (
    <tr className="border-t border-line align-top">
      <th scope="row" className="max-w-56 break-words px-3 py-2 text-left font-medium">
        {name}
      </th>
      <td className="px-3 py-2">{appliance.category}</td>
      <td className="px-3 py-2 text-right">{appliance.powerWatts}</td>
      <td className="px-3 py-2 text-right">{appliance.hoursPerDay}</td>
      <td className="px-3 py-2 text-right">{appliance.daysPerPeriod}</td>
      <td className="px-3 py-2 text-right">{appliance.quantity}</td>
      <td className="px-3 py-2 text-right">
        <DisplayValue value={formatEnergy(estimate?.energyKwh)} />
      </td>
      <td className="px-3 py-2 text-right">
        <DisplayValue value={formatCost(estimate?.estimatedCost)} />
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap gap-2 md:flex-nowrap">
          <Button
            aria-label={`Edit ${name}`}
            {...{ [EDIT_BUTTON_ATTRIBUTE]: id }}
            onClick={() => {
              onEdit(id);
            }}
          >
            <Pencil size={16} aria-hidden="true" />
            Edit
          </Button>
          <Button
            aria-label={`Duplicate ${name}`}
            disabled={isDuplicateBlocked}
            onClick={() => {
              onDuplicate(id);
            }}
          >
            <Copy size={16} aria-hidden="true" />
            Duplicate
          </Button>
          <Button
            variant="outlineDestructive"
            aria-label={`Delete ${name}`}
            onClick={() => {
              onDelete(id);
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Delete
          </Button>
        </div>
      </td>
    </tr>
  );
}
