import { MAX_NAME_LENGTH } from '../models/limits';
import type { Appliance } from '../models/appliance';
import type { OverrideMap, Scenario } from '../models/scenario';

import { generateUniqueId } from './id-format';

export const COPY_SUFFIX = ' (copy)';

/** Code points kept from the source name when the copy would exceed the limit (4.3, A-14). */
const COPY_SOURCE_MAX_LENGTH = MAX_NAME_LENGTH - Array.from(COPY_SUFFIX).length;

/** An Appliance without its id; the factory assigns the id. */
export type NewApplianceFields = Omit<Appliance, 'id'>;

/**
 * Every id a new Appliance must not reuse (1.4, 4.2): all Appliance ids and all override keys
 * of every Scenario and of the Working_Scenario.
 */
export function collectTakenApplianceIds(
  appliances: readonly Appliance[],
  scenarios: readonly Scenario[],
  workingOverrides: OverrideMap
): ReadonlySet<string> {
  const taken = new Set<string>();
  for (const appliance of appliances) taken.add(appliance.id);
  for (const scenario of scenarios) {
    for (const key of Object.keys(scenario.applianceOverrides)) taken.add(key);
  }
  for (const key of Object.keys(workingOverrides)) taken.add(key);
  return taken;
}

/**
 * Builds an Appliance with a fresh id (1.4, 4.2). `newId` is injected so the result is
 * deterministic in tests (30.4).
 */
export function createAppliance(
  fields: NewApplianceFields,
  takenIds: ReadonlySet<string>,
  newId: () => string
): Appliance {
  return { ...fields, id: generateUniqueId(newId, takenIds) };
}

/**
 * Name of a duplicated Appliance: the source name plus " (copy)" (4.3, A-14). When the result
 * would exceed 100 code points, the source part is cut to its first 93 code points. Code points
 * are counted with Array.from, so a surrogate pair is never split. Duplicating a copy yields
 * "X (copy) (copy)" (DP-33, A-47).
 */
export function createDuplicateName(sourceName: string): string {
  const sourceCodePoints = Array.from(sourceName);
  const keptCodePoints =
    sourceCodePoints.length + Array.from(COPY_SUFFIX).length > MAX_NAME_LENGTH
      ? sourceCodePoints.slice(0, COPY_SOURCE_MAX_LENGTH)
      : sourceCodePoints;
  return keptCodePoints.join('') + COPY_SUFFIX;
}
