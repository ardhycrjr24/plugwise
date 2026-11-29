import { limitNotices } from '@/components/dashboard/chart-formatting';
import { EstimateLabel } from '@/components/shared/estimate-label';
import { ScrollRegion } from '@/components/shared/scroll-region';
import type { Appliance, ApplianceId } from '@/domain/models/appliance';
import type { ApplianceEstimate } from '@/domain/models/calculation';
import { ApplianceRow } from './appliance-row';

export interface ApplianceListProps {
  appliances: readonly Appliance[];
  /** Per-Appliance results from the baseline summary, keyed by Appliance id. */
  estimates: ReadonlyMap<ApplianceId, ApplianceEstimate>;
  isDuplicateBlocked: boolean;
  onEdit: (id: ApplianceId) => void;
  onDuplicate: (id: ApplianceId) => void;
  onDelete: (id: ApplianceId) => void;
}

const HEADER_CLASS = 'px-4 py-3 text-left font-semibold';
const NUMERIC_HEADER_CLASS = 'px-4 py-3 text-right font-semibold';

/** One row per stored Appliance (5.1), horizontally scrollable on narrow screens. */
export function ApplianceList({ appliances, estimates, ...rowActions }: ApplianceListProps) {
  // The limit message sits next to the table that shows "Too large to estimate accurately" (39.3).
  const notices = limitNotices(
    appliances.flatMap((appliance) => {
      const estimate = estimates.get(appliance.id);
      return estimate === undefined
        ? []
        : [{ value: estimate.energyKwh }, { value: estimate.estimatedCost }];
    })
  );
  return (
    <div className="flex flex-col gap-3">
      <ScrollRegion className="panel" label="Appliance list">
        {/* wrap-break-word overrides the body's `overflow-wrap: anywhere` here: `anywhere` lets the table
            shrink columns below a word's width, which splits words such as "Quantity" mid-word. */}
        <table className="w-full min-w-[56rem] border-collapse wrap-break-word">
          <caption className="sr-only">Appliances and their estimated energy and cost</caption>
          <thead>
            <tr className="bg-surface-2">
              <th scope="col" className={HEADER_CLASS}>
                Name
              </th>
              <th scope="col" className={HEADER_CLASS}>
                Category
              </th>
              <th scope="col" className={NUMERIC_HEADER_CLASS}>
                Power (W)
              </th>
              <th scope="col" className={NUMERIC_HEADER_CLASS}>
                Hours per day
              </th>
              <th scope="col" className={NUMERIC_HEADER_CLASS}>
                Days per period
              </th>
              <th scope="col" className={NUMERIC_HEADER_CLASS}>
                Quantity
              </th>
              <th scope="col" className={NUMERIC_HEADER_CLASS}>
                <EstimateLabel /> energy
              </th>
              <th scope="col" className={NUMERIC_HEADER_CLASS}>
                <EstimateLabel /> cost
              </th>
              <th scope="col" className={HEADER_CLASS}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {appliances.map((appliance) => (
              <ApplianceRow
                key={appliance.id}
                appliance={appliance}
                estimate={estimates.get(appliance.id)}
                isDuplicateBlocked={rowActions.isDuplicateBlocked}
                onEdit={rowActions.onEdit}
                onDuplicate={rowActions.onDuplicate}
                onDelete={rowActions.onDelete}
              />
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      {notices.map((notice) => (
        <p key={notice} className="text-ink-muted text-sm">
          {notice}
        </p>
      ))}
    </div>
  );
}
