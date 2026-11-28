import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import type { Appliance } from '@/domain/models/appliance';

export interface DeleteApplianceDialogProps {
  appliance: Appliance;
  /** Saved Scenarios that hold an Override for this Appliance (3.1). */
  scenarioCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Destructive confirmation; initial focus is on Cancel (design §11.3). */
export function DeleteApplianceDialog({
  appliance,
  scenarioCount,
  onConfirm,
  onCancel,
}: DeleteApplianceDialogProps) {
  const scenarioNoun = scenarioCount === 1 ? 'saved scenario' : 'saved scenarios';
  return (
    <ConfirmDialog
      title="Delete appliance"
      destructive
      confirmLabel="Delete appliance"
      message={
        <>
          <p>
            Delete <strong>{appliance.name}</strong>? This cannot be undone.
          </p>
          <p className="mt-2">
            It has overrides in {scenarioCount} {scenarioNoun}. Those overrides will be removed.
          </p>
        </>
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
