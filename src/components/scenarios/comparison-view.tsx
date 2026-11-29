import type { ReactNode } from 'react';
import { limitNotices } from '@/components/dashboard/chart-formatting';
import { ChangeIndicator } from '@/components/shared/change-indicator';
import { DisplayValue } from '@/components/shared/display-value';
import { EmptyState } from '@/components/shared/empty-state';
import { SavingsValue } from '@/components/shared/savings-value';
import { ScrollRegion } from '@/components/shared/scroll-region';
import { VisuallyHidden } from '@/components/shared/visually-hidden';
import type { compareScenarios } from '@/domain/calculations';
import {
  formatCost,
  formatEnergy,
  formatPercentageChange,
  formatScenarioDate,
  type FormattedValue,
} from '@/domain/formatting/format';
import type {
  ComparisonResult,
  GuardedNumber,
  GuardedPercentage,
} from '@/domain/models/calculation';
import type { Scenario } from '@/domain/models/scenario';
import {
  BASELINE_NO_DIFFERENCE_TEXT,
  COMPARISON_TABLE_CAPTION,
  COMPARISON_TABLE_LABEL,
  CREATED_TERM,
  NO_SCENARIOS_TO_COMPARE_MESSAGE,
  SELECT_SCENARIO_PROMPT,
  TOTAL_TERM,
} from '@/pages/scenarios-messages';
import {
  BASELINE_TERM,
  COST_CARD_TITLE,
  DIFFERENCE_TERM,
  ENERGY_CARD_TITLE,
  PERCENTAGE_TERM,
  SAVED_TERM,
  COMPARISON_UNAVAILABLE_NOTICE,
} from '@/pages/simulator-messages';

type Comparisons = ReturnType<typeof compareScenarios>;
type Kind = 'energy' | 'cost';

export interface ComparisonViewProps {
  /** True when at least one Scenario is saved (18.9). */
  hasScenarios: boolean;
  /** Selected Scenarios in the order the user selected them (18.1, DP-8). */
  selected: readonly Scenario[];
  comparisons: Comparisons;
  /** The control that creates a Scenario, shown while none exist (18.9). */
  createAction: ReactNode;
}

interface QuantityFields {
  baseline: (comparisons: Extract<Comparisons, { ok: true }>['value']) => GuardedNumber;
  total: (result: ComparisonResult) => GuardedNumber;
  difference: (result: ComparisonResult) => GuardedNumber;
  percentage: (result: ComparisonResult) => GuardedPercentage;
  saved: (result: ComparisonResult) => GuardedNumber;
  format: (value: unknown) => FormattedValue;
  title: string;
}

const QUANTITIES: Readonly<Record<Kind, QuantityFields>> = {
  energy: {
    baseline: (value) => value.baseline.baselineEnergyKwh,
    total: (result) => result.simulatedEnergyKwh,
    difference: (result) => result.energyDifferenceKwh,
    percentage: (result) => result.energyPercentageDifference,
    saved: (result) => result.energySavedKwh,
    format: formatEnergy,
    title: ENERGY_CARD_TITLE,
  },
  cost: {
    baseline: (value) => value.baseline.baselineEstimatedCost,
    total: (result) => result.simulatedEstimatedCost,
    difference: (result) => result.costDifference,
    percentage: (result) => result.costPercentageDifference,
    saved: (result) => result.costSaved,
    format: formatCost,
    title: COST_CARD_TITLE,
  },
};

const ROW_HEADER_CLASS = 'px-3 py-2 text-left font-medium text-ink-muted';
const CELL_CLASS = 'px-3 py-2 align-top font-medium break-words';

function BaselineNoDifference() {
  return (
    <>
      <span aria-hidden="true">—</span>
      <VisuallyHidden>{BASELINE_NO_DIFFERENCE_TEXT}</VisuallyHidden>
    </>
  );
}

interface QuantityRowsProps {
  kind: Kind;
  value: Extract<Comparisons, { ok: true }>['value'];
  selected: readonly Scenario[];
}

/** The four rows of one quantity; every string comes from the Formatter or the shared components. */
function QuantityRows({ kind, value, selected }: QuantityRowsProps) {
  const fields = QUANTITIES[kind];
  const results = selected.map((scenario) => ({
    scenario,
    result: value.byScenarioId[scenario.id],
  }));
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" colSpan={selected.length + 2} className="px-3 pt-4 pb-1 text-left">
          {fields.title}
        </th>
      </tr>
      <tr>
        <th scope="row" className={ROW_HEADER_CLASS}>
          {TOTAL_TERM}
        </th>
        <td className={CELL_CLASS}>
          <DisplayValue value={fields.format(fields.baseline(value))} />
        </td>
        {results.map(({ scenario, result }) => (
          <td key={scenario.id} className={CELL_CLASS}>
            {result !== undefined && <DisplayValue value={fields.format(fields.total(result))} />}
          </td>
        ))}
      </tr>
      <tr>
        <th scope="row" className={ROW_HEADER_CLASS}>
          {DIFFERENCE_TERM}
        </th>
        <td className={CELL_CLASS}>
          <BaselineNoDifference />
        </td>
        {results.map(({ scenario, result }) => (
          <td key={scenario.id} className={CELL_CLASS}>
            {result !== undefined && (
              <span className="inline-flex items-center gap-2">
                <DisplayValue value={fields.format(fields.difference(result))} />
                <ChangeIndicator difference={fields.difference(result)} kind={kind} />
              </span>
            )}
          </td>
        ))}
      </tr>
      <tr>
        <th scope="row" className={ROW_HEADER_CLASS}>
          {PERCENTAGE_TERM}
        </th>
        <td className={CELL_CLASS}>
          <BaselineNoDifference />
        </td>
        {results.map(({ scenario, result }) => (
          <td key={scenario.id} className={CELL_CLASS}>
            {result !== undefined && (
              <DisplayValue value={formatPercentageChange(fields.percentage(result))} />
            )}
          </td>
        ))}
      </tr>
      <tr>
        <th scope="row" className={ROW_HEADER_CLASS}>
          {SAVED_TERM}
        </th>
        <td className={CELL_CLASS}>
          <BaselineNoDifference />
        </td>
        {results.map(({ scenario, result }) => (
          <td key={scenario.id} className={CELL_CLASS}>
            {result !== undefined && <SavingsValue saved={fields.saved(result)} kind={kind} />}
          </td>
        ))}
      </tr>
    </tbody>
  );
}

/**
 * Baseline first, then the selected Scenarios side by side (18.1–18.9). No value is calculated
 * here: the results come from `useScenarioComparisons`, the Simulator's Comparison_Calculator, and
 * the same Formatter and display components as the Simulator (18.5).
 */
export function ComparisonView({
  hasScenarios,
  selected,
  comparisons,
  createAction,
}: ComparisonViewProps) {
  if (!hasScenarios) {
    return <EmptyState title={NO_SCENARIOS_TO_COMPARE_MESSAGE} action={createAction} />;
  }
  if (selected.length === 0) {
    return <p className="text-ink-muted">{SELECT_SCENARIO_PROMPT}</p>;
  }
  if (!comparisons.ok) {
    return <p className="font-medium text-danger">{COMPARISON_UNAVAILABLE_NOTICE}</p>;
  }
  const { value } = comparisons;
  const notices = limitNotices(
    selected.flatMap((scenario) => {
      const result = value.byScenarioId[scenario.id];
      return result === undefined
        ? []
        : [
            { value: result.simulatedEnergyKwh },
            { value: result.energyDifferenceKwh },
            { value: result.energySavedKwh },
            { value: result.simulatedEstimatedCost },
            { value: result.costDifference },
            { value: result.costSaved },
          ];
    })
  );
  return (
    <>
      <ScrollRegion className="panel" label={COMPARISON_TABLE_LABEL}>
        <table className="w-full min-w-[48rem] border-collapse">
          <caption className="sr-only">{COMPARISON_TABLE_CAPTION}</caption>
          <thead>
            <tr className="bg-surface-2">
              <td className="px-3 py-3" />
              <th scope="col" className="px-3 py-3 text-left font-semibold">
                {BASELINE_TERM}
              </th>
              {selected.map((scenario) => (
                <th key={scenario.id} scope="col" className="px-3 py-3 text-left font-semibold">
                  <span className="break-words">{scenario.name}</span>
                  <span className="block text-sm font-normal text-ink-muted">
                    {CREATED_TERM} {formatScenarioDate(scenario.createdAt)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <QuantityRows kind="energy" value={value} selected={selected} />
          <QuantityRows kind="cost" value={value} selected={selected} />
        </table>
      </ScrollRegion>
      {notices.map((notice) => (
        <p key={notice} className="text-sm text-ink-muted">
          {notice}
        </p>
      ))}
    </>
  );
}
