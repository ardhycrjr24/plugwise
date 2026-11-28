import type { CalculationLimit } from '../models/calculation';
import { MAX_COST_IDR, MAX_ENERGY_KWH } from '../models/limits';
import { isIsoDateTimeWithZone } from '../validation/iso-date';

/**
 * Display formatting for every energy, monetary, percentage and power value (design §4.6, DP-3).
 * All rounding comes from `Intl.NumberFormat` (11.2, 11.8); there is no second rounding code path.
 */

/*
 * `signDisplay: 'negative'` (Intl.NumberFormat v3, design §4.6) is declared by TypeScript's ES2023 Intl
 * lib only, while tsconfig targets ES2020. This repeats that exact declaration so the option type-checks
 * without a cast; it is a no-op once the lib setting includes ES2023.
 */
declare global {
  // Augmenting the built-in Intl namespace is only possible with a namespace declaration.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Intl {
    interface NumberFormatOptionsSignDisplayRegistry {
      negative: never;
    }
  }
}

/** Result of every format function. `error` carries no text on purpose (11.10, DP-27). */
export type FormattedValue =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'notApplicable'; readonly text: string }
  | { readonly kind: 'outOfRange'; readonly text: string }
  | { readonly kind: 'error' };

/** Not_Applicable_Indicator text for a `null` Percentage_Change (11.12, D-10). */
export const NOT_APPLICABLE_TEXT = 'N/A — baseline is zero';

/** Text shown for an Out_Of_Range_Result (11.11, 39.3). */
export const OUT_OF_RANGE_TEXT = 'Too large to estimate accurately';

/**
 * Explicit locale so output never depends on the browser or OS default (11.2).
 * Exported so the sign probes of Task 12.2 use the same locale.
 */
export const FORMAT_LOCALE = 'id-ID';

/** Energy: exactly 2 fraction digits (11.3). `negative` hides the sign of zero and of values rounding to zero (11.9). */
export const ENERGY_FORMAT_OPTIONS = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'negative',
} as const satisfies Intl.NumberFormatOptions;

/**
 * Money: IDR with 0 fraction digits (11.4). The raw `Intl` output has a space after "Rp"; D-25
 * whitespace removal is applied by `renderCost`, so the final text is e.g. "Rp207.900".
 */
export const COST_FORMAT_OPTIONS = {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
  signDisplay: 'negative',
} as const satisfies Intl.NumberFormatOptions;

/**
 * Percentage points in decimal style, with "%" appended (DP-4): percent style would need an extra
 * division by 100 before the rounding decision. `exceptZero` gives "+" for positive values and no
 * sign for values that round to zero (11.5, 11.9).
 */
export const PERCENTAGE_CHANGE_FORMAT_OPTIONS = {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
} as const satisfies Intl.NumberFormatOptions;

/** Share of a total: 1 fraction digit, no "+" sign (13.7, 14.2). */
export const SHARE_FORMAT_OPTIONS = {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'negative',
} as const satisfies Intl.NumberFormatOptions;

/** Power: at most 2 fraction digits, trailing zeros omitted (11.6). */
export const POWER_FORMAT_OPTIONS = {
  maximumFractionDigits: 2,
  signDisplay: 'negative',
} as const satisfies Intl.NumberFormatOptions;

/** One U+0020 between number and unit (11.3, 11.6). */
export const ENERGY_UNIT_SUFFIX = ' kWh';
export const POWER_UNIT_SUFFIX = ' W';
/** Directly after the last digit, no space (11.5). */
export const PERCENT_SUFFIX = '%';

const energyFormat = new Intl.NumberFormat(FORMAT_LOCALE, ENERGY_FORMAT_OPTIONS);
const costFormat = new Intl.NumberFormat(FORMAT_LOCALE, COST_FORMAT_OPTIONS);
const percentageChangeFormat = new Intl.NumberFormat(
  FORMAT_LOCALE,
  PERCENTAGE_CHANGE_FORMAT_OPTIONS
);
const shareFormat = new Intl.NumberFormat(FORMAT_LOCALE, SHARE_FORMAT_OPTIONS);
const powerFormat = new Intl.NumberFormat(FORMAT_LOCALE, POWER_FORMAT_OPTIONS);

const ERROR_RESULT: FormattedValue = { kind: 'error' };
const OUT_OF_RANGE_RESULT: FormattedValue = { kind: 'outOfRange', text: OUT_OF_RANGE_TEXT };
const NOT_APPLICABLE_RESULT: FormattedValue = { kind: 'notApplicable', text: NOT_APPLICABLE_TEXT };

/** Detects an Out_Of_Range_Result from an untyped input without throwing. */
function isOutOfRangeInput(value: unknown): boolean {
  return (
    typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'outOfRange'
  );
}

/** Single place where a finite number becomes display text. */
function renderNumber(value: number, format: Intl.NumberFormat, suffix: string): string {
  return `${format.format(value)}${suffix}`;
}

/**
 * Removes every whitespace character, including the no-break space (D-25, 11.4). Whatever space
 * the ICU version puts after "Rp" (U+00A0 or U+0020) therefore never affects the output.
 */
function stripCurrencySpace(text: string): string {
  return text.replace(/\s/gu, '');
}

/**
 * Single place where a finite IDR amount becomes display text, e.g. 207900 → "Rp207.900",
 * −90000 → "-Rp90.000", −0 → "Rp0" (D-25). Used by `formatCost` and by the cost limit message.
 * This is the only caller of `stripCurrencySpace`.
 */
function renderCost(value: number): string {
  return stripCurrencySpace(costFormat.format(value));
}

/**
 * Rule 1 of design §4.6: finite number → text; Out_Of_Range_Result → outOfRange (11.11);
 * `null` → notApplicable only where `acceptsNull` (percentages, 11.12); anything else → error (11.10).
 * Total: never throws and never yields "NaN", "Infinity", "undefined" or "null".
 * `render` replaces the default `renderNumber` for a finite value (used for money only).
 */
function formatValue(
  value: unknown,
  format: Intl.NumberFormat,
  suffix: string,
  acceptsNull: boolean,
  render?: (finiteValue: number) => string
): FormattedValue {
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? { kind: 'text', text: render?.(value) ?? renderNumber(value, format, suffix) }
      : ERROR_RESULT;
  }
  if (value === null) {
    return acceptsNull ? NOT_APPLICABLE_RESULT : ERROR_RESULT;
  }
  return isOutOfRangeInput(value) ? OUT_OF_RANGE_RESULT : ERROR_RESULT;
}

/** Energy in kWh, e.g. 15.6 → "15,60 kWh", −60 → "-60,00 kWh", −0.004 → "0,00 kWh" (11.3, 11.9). */
export function formatEnergy(value: unknown): FormattedValue {
  return formatValue(value, energyFormat, ENERGY_UNIT_SUFFIX, false);
}

/**
 * Money in IDR: the `id-ID`/`IDR` `Intl` output with all whitespace removed (11.4, 7.5, D-6, D-25),
 * e.g. 207900 → "Rp207.900", −90000 → "-Rp90.000", 0 and −0 → "Rp0".
 */
export function formatCost(value: unknown): FormattedValue {
  return formatValue(value, costFormat, '', false, renderCost);
}

/**
 * Percentage_Change given in percentage points, e.g. −43.290043 → "-43,3%", 25 → "+25,0%",
 * −0.04 → "0,0%" (11.5, 11.9). `null` → Not_Applicable_Indicator (11.12).
 */
export function formatPercentageChange(value: unknown): FormattedValue {
  return formatValue(value, percentageChangeFormat, PERCENT_SUFFIX, true);
}

/** Share of a total in percentage points, e.g. 86.58… → "86,6%" (13.7, 14.2). */
export function formatShare(value: unknown): FormattedValue {
  return formatValue(value, shareFormat, PERCENT_SUFFIX, false);
}

/** Power in watts, e.g. 65 → "65 W", 7.5 → "7,5 W", 50000 → "50.000 W" (11.6). */
export function formatPower(value: unknown): FormattedValue {
  return formatValue(value, powerFormat, POWER_UNIT_SUFFIX, false);
}

/**
 * Visible message naming the exceeded Calculation_Limit and stating its value as formatted by the
 * Formatter (39.3, 11.3, 11.4). The energy limit uses the same Intl instance and suffix as `formatEnergy`; the cost limit uses `renderCost` like `formatCost`, so it reads "Rp…" without whitespace (D-25). The wording is not fixed by the spec (A-59).
 * `percentageNotFinite` is a design-internal guard without a Glossary limit value, so it has none.
 */
export function formatLimitMessage(limit: CalculationLimit): string {
  switch (limit) {
    case 'maxEnergyKwh':
      return `Estimated energy exceeds the calculation limit of ${renderNumber(MAX_ENERGY_KWH, energyFormat, ENERGY_UNIT_SUFFIX)}.`;
    case 'maxCostIdr':
      return `Estimated cost exceeds the calculation limit of ${renderCost(MAX_COST_IDR)}.`;
    case 'percentageNotFinite':
      return 'The percentage change is too large to calculate.';
  }
}

/** Shown when a Scenario `createdAt` cannot be read as a date; fixed and free of user data. */
export const SCENARIO_DATE_FALLBACK_TEXT = 'Date unavailable';
function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}
/**
 * Scenario creation date as local `YYYY-MM-DD HH:mm` (DP-28, 17.7, 18.1). Uses the local-time getters
 * of `Date`, so the result depends on the process time zone by design. An unreadable value gives
 * `SCENARIO_DATE_FALLBACK_TEXT`.
 *
 * @param isoString - ISO 8601 timestamp such as `Scenario.createdAt`
 */
export function formatScenarioDate(isoString: string): string {
  // The strict check also rejects calendar overflow such as 2026-02-30, which `Date` would roll over.
  if (!isIsoDateTimeWithZone(isoString)) {
    return SCENARIO_DATE_FALLBACK_TEXT;
  }
  const date = new Date(isoString);
  const year = String(date.getFullYear()).padStart(4, '0');
  const day = `${year}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
  return `${day} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}
