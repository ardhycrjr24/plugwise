/**
 * Writes one console error entry that contains only the context and the error type (design §10.7,
 * DP-26, requirement 28.3).
 *
 * The error message and stack are never logged because they can contain Appliance or Scenario
 * text, raw stored content or imported file content.
 *
 * @param context - a fixed, developer-written label such as `'bootstrap'`; never user data
 * @param error - the caught value; only its `name` (or `typeof`) is used
 */
export function logError(context: string, error: unknown): void {
  const errorName = error instanceof Error ? error.name : typeof error;
  console.error('[PlugWise]', context, errorName);
}
