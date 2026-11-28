/**
 * Shared numeric tolerances for tests (design §4.5, requirement 39.6, D-21).
 *
 * No test hand-codes a tolerance: every comparison of a computed value goes through one of the
 * four `expect*Close` helpers. Rejections throw the assertion error of `expect`, so a property
 * test run through `fc.assert` reports the failing input (37.2).
 */

/** u = 2⁻⁵³ chains of at most 204 roundings give γ₂₀₄ ≈ 2.2649e-14; 1e-13 leaves a ≈4.4× margin. */
export const VALUE_RELATIVE_TOLERANCE = 1e-13;
/** Differences and saved values: relative to max(|B|, |S|), same constant (16.7, 39.6). */
export const DIFFERENCE_RELATIVE_TOLERANCE = 1e-13;
/** Percentage_Change: `1e-11 × (|S| + |B|) / |B|` percentage points (16.9, 39.6). */
export const PERCENT_RELATIVE_TOLERANCE = 1e-11;

/** Absolute tolerances of the Requirement 29 reference cases only. */
export const REFERENCE_TOLERANCE = {
  kwh: 1e-9,
  rp: 1e-6,
  percent: 1e-6,
} as const;

export type ReferenceUnit = keyof typeof REFERENCE_TOLERANCE;

/** `1e-13 × |expected|` (energy and cost values). Zero means exact equality is required. */
export function valueTolerance(expected: number): number {
  return VALUE_RELATIVE_TOLERANCE * Math.abs(expected);
}

/** `1e-13 × max(|B|, |S|)` (Energy/Cost difference and saved values). */
export function differenceTolerance(baseline: number, simulated: number): number {
  return DIFFERENCE_RELATIVE_TOLERANCE * Math.max(Math.abs(baseline), Math.abs(simulated));
}

/**
 * `1e-11 × (|S| + |B|) / |B|` percentage points. Callers must not pass a zero baseline: the
 * Percentage_Change is `null` there and has no tolerance.
 */
export function percentTolerance(baseline: number, simulated: number): number {
  return (
    (PERCENT_RELATIVE_TOLERANCE * (Math.abs(simulated) + Math.abs(baseline))) / Math.abs(baseline)
  );
}

function describeCase(actual: unknown, expected: unknown, tolerance: number): string {
  return `actual=${String(actual)}, expected=${String(expected)}, tolerance=${tolerance}`;
}

function expectWithin(actual: number, expected: number, tolerance: number): void {
  const description = describeCase(actual, expected, tolerance);
  expect(Number.isFinite(actual), `actual value is not finite (${description})`).toBe(true);
  expect(Number.isFinite(expected), `expected value is not finite (${description})`).toBe(true);
  if (tolerance === 0) {
    // Exact-equality rule: `-0` equals `0` here, as it does for every computed zero.
    expect(actual === expected, `exact equality required (${description})`).toBe(true);
    return;
  }
  expect(
    Math.abs(actual - expected),
    `|actual - expected| exceeds the tolerance (${description})`
  ).toBeLessThanOrEqual(tolerance);
}

/**
 * Energy and cost values (per-Appliance, category, totals, simulated totals):
 * `|actual − expected| ≤ 1e-13 × |expected|`, exact equality when `expected` is 0.
 */
export function expectValueClose(actual: number, expected: number): void {
  expectWithin(actual, expected, valueTolerance(expected));
}

/**
 * Energy_Difference, Energy_Saved, Cost_Difference, Cost_Saved:
 * `≤ 1e-13 × max(|B|, |S|)`. When the Baseline and simulated values are equal the difference is
 * identical by construction (16.6) and must match exactly.
 */
export function expectDifferenceClose(
  actual: number,
  expected: number,
  baseline: number,
  simulated: number
): void {
  const tolerance = baseline === simulated ? 0 : differenceTolerance(baseline, simulated);
  expectWithin(actual, expected, tolerance);
}

/**
 * Percentage_Change: `≤ 1e-11 × (|S| + |B|) / |B|` percentage points. A zero Baseline has no
 * percentage: both `actual` and `expected` must then be `null` (16.4).
 */
export function expectPercentClose(
  actual: number | null,
  expected: number | null,
  baseline: number,
  simulated: number
): void {
  if (baseline === 0) {
    expect(actual, 'percentage must be null for a zero Baseline').toBeNull();
    expect(expected, 'expected percentage must be null for a zero Baseline').toBeNull();
    return;
  }
  if (actual === null || expected === null) {
    expect.fail(
      `percentage must be a number for a non-zero Baseline (actual=${String(actual)}, expected=${String(expected)})`
    );
  }
  expectWithin(actual, expected, percentTolerance(baseline, simulated));
}

/** Requirement 29 reference cases: absolute 1e-9 kWh, 1e-6 Rp, 1e-6 percentage points. */
export function expectReferenceClose(actual: number, expected: number, unit: ReferenceUnit): void {
  expectWithin(actual, expected, REFERENCE_TOLERANCE[unit]);
}
