/**
 * Accepted id format for imported and stored data (design 3.9, DP-10). Admits UUIDs and the
 * demo ids; rejects whitespace, dots, slashes and non-ASCII characters.
 */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Names that match ID_PATTERN but are rejected as ids, in addition to the forbidden-key
 * scan of 23.8 (design 3.9, DP-10).
 */
export const FORBIDDEN_ID_NAMES: readonly string[] = ['__proto__', 'constructor', 'prototype'];

export function isValidId(value: string): boolean {
  return ID_PATTERN.test(value) && !FORBIDDEN_ID_NAMES.includes(value);
}

/**
 * Calls `newId` until it returns an id that is not in `takenIds` (design 3.9). The loop makes
 * uniqueness a guarantee and lets tests inject a deterministic generator.
 */
export function generateUniqueId(newId: () => string, takenIds: ReadonlySet<string>): string {
  let candidate = newId();
  while (takenIds.has(candidate)) {
    candidate = newId();
  }
  return candidate;
}
