import type { ComparisonResult } from '@/domain/models/calculation';
import type { Scenario } from '@/domain/models/scenario';
import { ScenarioCard } from './scenario-card';

export interface ScenarioListProps {
  /** Already in display order (newest first, DP-8). */
  scenarios: readonly Scenario[];
  /** Results keyed by Scenario id; `null` while the calculation is unavailable. */
  results: Readonly<Record<string, ComparisonResult>> | null;
  selectedIds: readonly string[];
  onCompareChange: (scenario: Scenario, isSelected: boolean) => void;
  onOpenInSimulator: (id: string) => void;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
}

/** Every saved Scenario in the given order (17.7). */
export function ScenarioList({
  scenarios,
  results,
  selectedIds,
  ...cardActions
}: ScenarioListProps) {
  return (
    <ul
      className={
        // A lone card keeps a readable width instead of filling half of an otherwise empty row.
        scenarios.length === 1
          ? 'grid max-w-2xl list-none grid-cols-1 gap-4 p-0'
          : 'grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2'
      }
    >
      {scenarios.map((scenario) => (
        <li key={scenario.id} className="min-w-0">
          <ScenarioCard
            scenario={scenario}
            result={results?.[scenario.id]}
            isSelected={selectedIds.includes(scenario.id)}
            onCompareChange={cardActions.onCompareChange}
            onOpenInSimulator={cardActions.onOpenInSimulator}
            onRename={cardActions.onRename}
            onDelete={cardActions.onDelete}
          />
        </li>
      ))}
    </ul>
  );
}
