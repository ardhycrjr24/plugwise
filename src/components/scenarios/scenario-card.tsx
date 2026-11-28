import { useId } from 'react';
import { Pencil, SlidersHorizontal, Trash2 } from 'lucide-react';
import { limitNotices } from '@/components/dashboard/chart-formatting';
import { LINK_BUTTON_CLASSES, hrefForRoute } from '@/components/dashboard/route-links';
import { Button } from '@/components/shared/button';
import { Checkbox } from '@/components/shared/checkbox';
import { DisplayValue } from '@/components/shared/display-value';
import { SavingsValue } from '@/components/shared/savings-value';
import { ComparisonRow } from '@/components/simulator/comparison-summary';
import { formatCost, formatEnergy, formatScenarioDate } from '@/domain/formatting/format';
import type { ComparisonResult } from '@/domain/models/calculation';
import type { Scenario } from '@/domain/models/scenario';
import {
  COMPARE_LABEL,
  COST_CHANGE_TERM,
  CREATED_TERM,
  DELETE_SCENARIO_LABEL,
  ENERGY_CHANGE_TERM,
  OPEN_IN_SIMULATOR_LABEL,
  RENAME_SCENARIO_LABEL,
  compareScenarioName,
  deleteScenarioName,
  openInSimulatorName,
  renameScenarioName,
} from '@/pages/scenarios-messages';
import { COST_CARD_TITLE, ENERGY_CARD_TITLE } from '@/pages/simulator-messages';

export interface ScenarioCardProps {
  scenario: Scenario;
  /** Result against the current Baseline; `undefined` while the calculation is unavailable. */
  result: ComparisonResult | undefined;
  isSelected: boolean;
  onCompareChange: (scenario: Scenario, isSelected: boolean) => void;
  onOpenInSimulator: (id: string) => void;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
}

/** One saved Scenario with its simulated totals and controls (17.7, 15.17, 17.4, 17.5, 18.1). */
export function ScenarioCard({
  scenario,
  result,
  isSelected,
  onCompareChange,
  onOpenInSimulator,
  onRename,
  onDelete,
}: ScenarioCardProps) {
  const headingId = useId();
  const { id, name, description, createdAt } = scenario;
  // Out-of-range values keep their limit message inside the same card (39.3).
  const notices =
    result === undefined
      ? []
      : limitNotices([
          { value: result.simulatedEnergyKwh },
          { value: result.simulatedEstimatedCost },
          { value: result.energySavedKwh },
          { value: result.costSaved },
        ]);
  return (
    <article aria-labelledby={headingId} className="card flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id={headingId} className="text-lg font-semibold break-words">
          {name}
        </h3>
        {description !== '' && <p className="break-words text-ink-muted">{description}</p>}
        <p className="text-sm text-ink-muted">
          {CREATED_TERM} <time dateTime={createdAt}>{formatScenarioDate(createdAt)}</time>
        </p>
      </div>
      {result !== undefined && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
          <ComparisonRow term={ENERGY_CARD_TITLE}>
            <DisplayValue value={formatEnergy(result.simulatedEnergyKwh)} />
          </ComparisonRow>
          <ComparisonRow term={COST_CARD_TITLE}>
            <DisplayValue value={formatCost(result.simulatedEstimatedCost)} />
          </ComparisonRow>
          <ComparisonRow term={ENERGY_CHANGE_TERM}>
            <SavingsValue saved={result.energySavedKwh} kind="energy" />
          </ComparisonRow>
          <ComparisonRow term={COST_CHANGE_TERM}>
            <SavingsValue saved={result.costSaved} kind="cost" />
          </ComparisonRow>
        </dl>
      )}
      {notices.map((notice) => (
        <p key={notice} className="text-sm text-ink-muted">
          {notice}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={hrefForRoute('simulator')}
          aria-label={openInSimulatorName(name)}
          className={LINK_BUTTON_CLASSES}
          onClick={() => {
            onOpenInSimulator(id);
          }}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          {OPEN_IN_SIMULATOR_LABEL}
        </a>
        <Button
          aria-label={renameScenarioName(name)}
          onClick={() => {
            onRename(id);
          }}
        >
          <Pencil size={16} aria-hidden="true" />
          {RENAME_SCENARIO_LABEL}
        </Button>
        <Button
          aria-label={deleteScenarioName(name)}
          onClick={() => {
            onDelete(id);
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
          {DELETE_SCENARIO_LABEL}
        </Button>
        <Checkbox
          label={COMPARE_LABEL}
          aria-label={compareScenarioName(name)}
          checked={isSelected}
          onCheckedChange={(checked) => {
            onCompareChange(scenario, checked);
          }}
        />
      </div>
    </article>
  );
}
