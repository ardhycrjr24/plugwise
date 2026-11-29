import { useId, type ReactNode } from 'react';
import { limitNotices } from '@/components/dashboard/chart-formatting';
import { ChangeIndicator } from '@/components/shared/change-indicator';
import { DisplayValue } from '@/components/shared/display-value';
import { SavingsValue } from '@/components/shared/savings-value';
import { formatCost, formatEnergy, formatPercentageChange } from '@/domain/formatting/format';
import type { ComparisonResult } from '@/domain/models/calculation';
import {
  BASELINE_TERM,
  COST_CARD_TITLE,
  DIFFERENCE_TERM,
  ENERGY_CARD_TITLE,
  PERCENTAGE_TERM,
  SAVED_TERM,
  SIMULATED_TERM,
} from '@/pages/simulator-messages';

interface ComparisonCardProps {
  /** Carries the Estimate_Label (12.1, 12.5). */
  title: string;
  children: ReactNode;
}

/** One card per quantity; every value inside it is labelled by the card title (12.1). */
export function ComparisonCard({ title, children }: ComparisonCardProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="card flex min-w-0 flex-col gap-3">
      <h3 id={headingId} className="text-lg font-semibold">
        {title}
      </h3>
      {/* Label above value below 640 px: the "auto" label column took the long label's full width and
          left the value column 5 px at 320 px, so values spilled out of the card (34.1). */}
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-2">
        {children}
      </dl>
    </section>
  );
}

interface ComparisonRowProps {
  term: string;
  children: ReactNode;
}

export function ComparisonRow({ term, children }: ComparisonRowProps) {
  return (
    <div className="contents">
      <dt className="text-ink-muted">{term}</dt>
      <dd className="min-w-0 font-medium break-words">{children}</dd>
    </div>
  );
}

export interface ComparisonSummaryProps {
  comparison: ComparisonResult;
}

/**
 * Baseline, simulated, difference, percentage change and saved value for energy and cost
 * (16.1–16.3, 16.8, 12.4–12.7). Every string comes from the Formatter or the shared display
 * components; nothing is calculated here.
 */
export function ComparisonSummary({ comparison }: ComparisonSummaryProps) {
  const energyNotices = limitNotices([
    { value: comparison.baselineEnergyKwh },
    { value: comparison.simulatedEnergyKwh },
    { value: comparison.energyDifferenceKwh },
    { value: comparison.energySavedKwh },
  ]);
  const costNotices = limitNotices([
    { value: comparison.baselineEstimatedCost },
    { value: comparison.simulatedEstimatedCost },
    { value: comparison.costDifference },
    { value: comparison.costSaved },
  ]);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <ComparisonCard title={ENERGY_CARD_TITLE}>
        <ComparisonRow term={BASELINE_TERM}>
          <DisplayValue value={formatEnergy(comparison.baselineEnergyKwh)} />
        </ComparisonRow>
        <ComparisonRow term={SIMULATED_TERM}>
          <DisplayValue value={formatEnergy(comparison.simulatedEnergyKwh)} />
        </ComparisonRow>
        <ComparisonRow term={DIFFERENCE_TERM}>
          <span className="inline-flex items-center gap-2">
            <DisplayValue value={formatEnergy(comparison.energyDifferenceKwh)} />
            <ChangeIndicator difference={comparison.energyDifferenceKwh} kind="energy" />
          </span>
        </ComparisonRow>
        <ComparisonRow term={PERCENTAGE_TERM}>
          <DisplayValue value={formatPercentageChange(comparison.energyPercentageDifference)} />
        </ComparisonRow>
        <ComparisonRow term={SAVED_TERM}>
          <SavingsValue saved={comparison.energySavedKwh} kind="energy" />
        </ComparisonRow>
        {energyNotices.map((notice) => (
          <p key={notice} className="col-span-full text-sm text-ink-muted">
            {notice}
          </p>
        ))}
      </ComparisonCard>
      <ComparisonCard title={COST_CARD_TITLE}>
        <ComparisonRow term={BASELINE_TERM}>
          <DisplayValue value={formatCost(comparison.baselineEstimatedCost)} />
        </ComparisonRow>
        <ComparisonRow term={SIMULATED_TERM}>
          <DisplayValue value={formatCost(comparison.simulatedEstimatedCost)} />
        </ComparisonRow>
        <ComparisonRow term={DIFFERENCE_TERM}>
          <span className="inline-flex items-center gap-2">
            <DisplayValue value={formatCost(comparison.costDifference)} />
            <ChangeIndicator difference={comparison.costDifference} kind="cost" />
          </span>
        </ComparisonRow>
        <ComparisonRow term={PERCENTAGE_TERM}>
          <DisplayValue value={formatPercentageChange(comparison.costPercentageDifference)} />
        </ComparisonRow>
        <ComparisonRow term={SAVED_TERM}>
          <SavingsValue saved={comparison.costSaved} kind="cost" />
        </ComparisonRow>
        {costNotices.map((notice) => (
          <p key={notice} className="col-span-full text-sm text-ink-muted">
            {notice}
          </p>
        ))}
      </ComparisonCard>
    </div>
  );
}
