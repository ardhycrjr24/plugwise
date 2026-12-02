import { FlaskConical, Ghost, Plug, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { DisplayValue } from '@/components/shared/display-value';
import { formatCost, formatEnergy } from '@/domain/formatting/format';
import type { BaselineSummary } from '@/domain/models/calculation';
import { NO_APPLIANCES_MESSAGE } from '@/pages/dashboard-messages';
import { limitNotices } from './chart-formatting';

export interface SummaryCardsProps {
  summary: BaselineSummary;
  billingPeriodDays: number;
}

interface SummaryCardProps {
  title: string;
  Icon: LucideIcon;
  children: ReactNode;
}

function SummaryCard({ title, Icon, children }: SummaryCardProps) {
  return (
    <div className="card flex min-w-0 flex-col gap-2">
      <h3 className="text-ink-muted flex items-center gap-2 text-sm font-semibold">
        <Icon aria-hidden="true" size={18} className="shrink-0 text-accent" />
        {title}
      </h3>
      {children}
    </div>
  );
}

const VALUE_CLASSES = 'readout text-2xl font-semibold tracking-tight break-words';

/** Totals, record count and highest consumer, all from the Baseline summary (13.1–13.4, 13.12). */
export function SummaryCards({ summary, billingPeriodDays }: SummaryCardsProps) {
  const { totalEnergyKwh, totalEstimatedCost, highestConsumer, applianceCount } = summary;
  const totalNotices = limitNotices([{ value: totalEnergyKwh }, { value: totalEstimatedCost }]);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
      <SummaryCard title="Total estimated energy (kWh)" Icon={FlaskConical}>
        <p className={VALUE_CLASSES}>
          <DisplayValue value={formatEnergy(totalEnergyKwh)} />
        </p>
        <p className="text-ink-muted text-sm">{`Estimated for ${billingPeriodDays} ${billingPeriodDays === 1 ? 'day' : 'days'} (billing period)`}</p>
      </SummaryCard>
      <SummaryCard title="Total estimated cost" Icon={Zap}>
        <p className={VALUE_CLASSES}>
          <DisplayValue value={formatCost(totalEstimatedCost)} />
        </p>
        <p className="text-ink-muted text-sm">Estimated for the same period</p>
      </SummaryCard>
      <SummaryCard title="Appliance records" Icon={Plug}>
        <p className={VALUE_CLASSES}>{applianceCount}</p>
      </SummaryCard>
      <SummaryCard title="Highest estimated consumer" Icon={Ghost}>
        {highestConsumer === null ? (
          <p className="text-ink-muted">{NO_APPLIANCES_MESSAGE}</p>
        ) : (
          <>
            <p className={VALUE_CLASSES}>{highestConsumer.name}</p>
            <p>
              <DisplayValue value={formatEnergy(highestConsumer.energyKwh)} />
              {' · '}
              <DisplayValue value={formatCost(highestConsumer.estimatedCost)} />
            </p>
          </>
        )}
      </SummaryCard>
      {totalNotices.map((notice) => (
        <p key={notice} className="text-ink-muted text-sm md:col-span-2 lg:col-span-4">
          {notice}
        </p>
      ))}
    </div>
  );
}
