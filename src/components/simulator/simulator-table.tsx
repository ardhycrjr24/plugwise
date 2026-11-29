import { ScrollRegion } from '@/components/shared/scroll-region';
import type { Appliance, ApplianceId } from '@/domain/models/appliance';
import type {
  OverrideMap,
  OverridableNumericField,
  WorkingScenario,
} from '@/domain/models/scenario';
import { SimulatorRow } from './simulator-row';

export interface SimulatorTableProps {
  appliances: readonly Appliance[];
  overrides: OverrideMap;
  invalidInputs: WorkingScenario['invalidInputs'];
  /** Rows re-create their typed text when this changes (reset or open, §5.6). */
  resetCounter: number;
  onInputChange: (id: ApplianceId, field: OverridableNumericField, raw: string) => void;
  onIncludedChange: (id: ApplianceId, isIncluded: boolean) => void;
}

const HEADER_CLASS = 'px-3 py-3 text-left font-semibold';

/** One memoized row per stored Appliance (15.2), horizontally scrollable on narrow screens (34.5). */
export function SimulatorTable({
  appliances,
  overrides,
  invalidInputs,
  resetCounter,
  onInputChange,
  onIncludedChange,
}: SimulatorTableProps) {
  return (
    <ScrollRegion className="panel" label="Simulator appliances">
      <table className="w-full min-w-[60rem] border-collapse wrap-break-word">
        <caption className="sr-only">
          Appliances with the usage values you can change for the simulation
        </caption>
        <thead>
          <tr className="bg-surface-2">
            <th scope="col" className={HEADER_CLASS}>
              Appliance
            </th>
            <th scope="col" className={`${HEADER_CLASS} text-right`}>
              {/* Only the space may break: "read-only" must not split at its hyphen. */}
              Power <span className="whitespace-nowrap">(read-only)</span>
            </th>
            <th scope="col" className={HEADER_CLASS}>
              Hours per day
            </th>
            <th scope="col" className={HEADER_CLASS}>
              Days per period
            </th>
            <th scope="col" className={HEADER_CLASS}>
              Quantity
            </th>
            <th scope="col" className={HEADER_CLASS}>
              Include
            </th>
          </tr>
        </thead>
        <tbody>
          {appliances.map((appliance) => (
            <SimulatorRow
              key={`${appliance.id}:${resetCounter}`}
              appliance={appliance}
              override={overrides[appliance.id]}
              invalid={invalidInputs[appliance.id]}
              onInputChange={onInputChange}
              onIncludedChange={onIncludedChange}
            />
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
