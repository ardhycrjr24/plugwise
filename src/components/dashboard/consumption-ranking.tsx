import { DisplayValue } from '@/components/shared/display-value';
import { EmptyState } from '@/components/shared/empty-state';
import { ScrollRegion } from '@/components/shared/scroll-region';
import { TABLE_HEAD_ROW_CLASS } from '@/components/shared/table-styles';
import { formatCost, formatEnergy } from '@/domain/formatting/format';
import type { RankedEstimate } from '@/domain/models/calculation';
import {
  NO_APPLIANCES_HINT,
  NO_APPLIANCES_MESSAGE,
  RANKING_HEADING,
} from '@/pages/dashboard-messages';
import { limitNotices } from './chart-formatting';

export interface ConsumptionRankingProps {
  ranking: readonly RankedEstimate[];
}

const HEADER = 'px-4 py-3 text-left font-semibold';
const NUMERIC_HEADER = 'px-4 py-3 text-right font-semibold';
const CELL = 'px-4 py-3 break-words';
const NUMERIC_CELL = 'px-4 py-3 text-right';

/** Every stored Appliance once, in ranking order (13.6). */
export function ConsumptionRanking({ ranking }: ConsumptionRankingProps) {
  if (ranking.length === 0) {
    return <EmptyState title={NO_APPLIANCES_MESSAGE}>{NO_APPLIANCES_HINT}</EmptyState>;
  }
  const notices = limitNotices(
    ranking.flatMap((row) => [{ value: row.energyKwh }, { value: row.estimatedCost }])
  );
  return (
    <div className="flex flex-col gap-3">
      <ScrollRegion className="panel" label={`${RANKING_HEADING} table`}>
        <table className="w-full border-collapse">
          <caption className="sr-only">Appliances ranked by estimated energy</caption>
          <thead>
            <tr className={TABLE_HEAD_ROW_CLASS}>
              <th scope="col" className={HEADER}>
                Rank
              </th>
              <th scope="col" className={HEADER}>
                Appliance
              </th>
              <th scope="col" className={NUMERIC_HEADER}>
                Estimated energy (kWh)
              </th>
              <th scope="col" className={NUMERIC_HEADER}>
                Estimated cost
              </th>
            </tr>
          </thead>
          <tbody>
            {ranking.map((row) => (
              <tr key={row.applianceId} className="border-line border-b last:border-b-0">
                <td className={CELL}>{row.rank}</td>
                <th scope="row" className={`${CELL} text-left font-medium`}>
                  {row.name}
                </th>
                <td className={NUMERIC_CELL}>
                  <DisplayValue value={formatEnergy(row.energyKwh)} />
                </td>
                <td className={NUMERIC_CELL}>
                  <DisplayValue value={formatCost(row.estimatedCost)} />
                </td>
              </tr>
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
