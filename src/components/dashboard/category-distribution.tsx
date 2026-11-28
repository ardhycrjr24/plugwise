import { DisplayValue } from '@/components/shared/display-value';
import { EmptyState } from '@/components/shared/empty-state';
import { ScrollRegion } from '@/components/shared/scroll-region';
import { formatEnergy } from '@/domain/formatting/format';
import type { CategoryEstimate } from '@/domain/models/calculation';
import {
  CATEGORY_HEADING,
  NO_APPLIANCES_HINT,
  NO_APPLIANCES_MESSAGE,
} from '@/pages/dashboard-messages';
import { formatCostShare, limitNotices } from './chart-formatting';

export interface CategoryDistributionProps {
  categories: readonly CategoryEstimate[];
}

const HEADER = 'px-3 py-2 text-left font-semibold';
const NUMERIC_HEADER = 'px-3 py-2 text-right font-semibold';

/** Total energy and share of the Baseline total per non-empty category (13.7). */
export function CategoryDistribution({ categories }: CategoryDistributionProps) {
  if (categories.length === 0) {
    return <EmptyState title={NO_APPLIANCES_MESSAGE}>{NO_APPLIANCES_HINT}</EmptyState>;
  }
  const notices = limitNotices(categories.map((row) => ({ value: row.energyKwh })));
  return (
    <div className="flex flex-col gap-2">
      <ScrollRegion label={`${CATEGORY_HEADING} table`}>
        <table className="w-full border-collapse">
          <caption className="sr-only">Estimated energy and share per category</caption>
          <thead>
            <tr className="border-line border-b">
              <th scope="col" className={HEADER}>
                Category
              </th>
              <th scope="col" className={NUMERIC_HEADER}>
                Estimated energy (kWh)
              </th>
              <th scope="col" className={NUMERIC_HEADER}>
                Estimated share of total
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map((row) => (
              <tr key={row.category} className="border-line border-b">
                <th scope="row" className="px-3 py-2 text-left font-medium break-words">
                  {row.category}
                </th>
                <td className="px-3 py-2 text-right">
                  <DisplayValue value={formatEnergy(row.energyKwh)} />
                </td>
                <td className="px-3 py-2 text-right">
                  <DisplayValue value={formatCostShare(row.sharePercent)} />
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
