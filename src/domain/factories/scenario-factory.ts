import type { Scenario } from '../models/scenario';

import { generateUniqueId } from './id-format';

export interface NewScenarioFields {
  readonly name: string;
  /** Empty string when none (17.1). */
  readonly description: string;
}

/**
 * Builds a Scenario with a unique id, no Overrides and `createdAt` from the injected clock
 * as UTC ISO 8601 (17.1, 22.3). `takenIds` holds all stored Scenario ids.
 */
export function createScenario(
  fields: NewScenarioFields,
  takenIds: ReadonlySet<string>,
  newId: () => string,
  now: () => Date
): Scenario {
  return {
    id: generateUniqueId(newId, takenIds),
    name: fields.name,
    description: fields.description,
    applianceOverrides: {},
    createdAt: now().toISOString(),
  };
}
