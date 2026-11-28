/**
 * Scenario name and description validation (requirement 17.2, 23.13; design §10.1, §10.4).
 * Overrides are validated in `override.ts`; ids and `createdAt` belong to the data-set validator.
 */
import type { Scenario } from '../models/scenario';
import type { ValidationResult } from '../models/validation-result';
import {
  asRecord,
  checkDescriptionText,
  checkName,
  collectErrors,
  invalidResult,
  readOwn,
  readText,
  validResult,
} from './appliance';
import { trimText } from './text';

/** The two Scenario fields a user types. */
export type ScenarioMeta = Pick<Scenario, 'name' | 'description'>;

/** Raw dialog state: both fields as typed. */
export interface ScenarioMetaDraft {
  name: string;
  description: string;
}

const NAME_LABEL = 'Scenario name';
const DESCRIPTION_LABEL = 'Scenario description';

/**
 * Validates a Scenario name and description of unknown type (value layer): `name` is not
 * whitespace-only and at most 100 code points; `description` is a string of at most 500 code
 * points (an empty string is valid; a missing one is not, because `Scenario.description` is
 * always a string). Nothing is trimmed. Never throws.
 *
 * @param candidate - any value, usually parsed JSON
 */
export function validateScenarioMeta(candidate: unknown): ValidationResult<ScenarioMeta> {
  const record = asRecord(candidate);
  const name = checkName(readOwn(record, 'name'), NAME_LABEL);
  const description = checkDescriptionText(readOwn(record, 'description'), DESCRIPTION_LABEL);
  if (name.ok && description.ok) {
    return validResult({ name: name.value, description: description.value });
  }
  return invalidResult(collectErrors({ name, description }));
}

/**
 * Validates the Scenario dialog text (draft layer). Both fields are trimmed (DP-7); an empty
 * description stays `""` (17.1, design §10.3).
 *
 * @param draft - the dialog state, every field as typed
 */
export function validateScenarioMetaDraft(
  draft: ScenarioMetaDraft
): ValidationResult<ScenarioMeta> {
  return validateScenarioMeta({
    name: trimText(readText(draft, 'name')),
    description: trimText(readText(draft, 'description')),
  });
}
