/**
 * Exact decimal oracle for Property 43 (design §4.8, requirements 37.10 and 39.5).
 *
 * A value is `units / 10^scale` with `units` a BigInt and `scale` a non-negative integer, so
 * sums and products of inputs with at most 2 fraction digits are exact. Rounding is
 * half away from zero (`halfExpand`, the rule of 11.8) applied to the exact value. The module
 * formats with the `id-ID` conventions of the Formatter (`.` groups, `,` decimal separator,
 * `Rp` without a space) without using `Intl`, so it is independent of the code under test.
 */

export interface ExactDecimal {
  readonly units: bigint;
  /** Number of fraction digits carried by `units`; never negative. */
  readonly scale: number;
}

/** Display precision (11.3, 11.4): energy 2 fraction digits, cost 0. */
export const DISPLAY_FRACTION_DIGITS = { energy: 2, cost: 0 } as const;

/** D-21 exclusion window factor: 1e-13 × S. */
const WINDOW_SCALE_DIGITS = 13;

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

function alignScales(a: ExactDecimal, b: ExactDecimal): { a: bigint; b: bigint; scale: number } {
  const scale = Math.max(a.scale, b.scale);
  return { a: a.units * pow10(scale - a.scale), b: b.units * pow10(scale - b.scale), scale };
}

const DECIMAL_TEXT = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;

/** Parses a plain or exponent decimal text such as `12.34`, `-0.5`, or `1e-7`. */
export function exactFromString(text: string): ExactDecimal {
  const match = DECIMAL_TEXT.exec(text);
  if (match === null) throw new RangeError(`Not a decimal number: ${text}`);
  const [, sign = '', integerDigits = '', fractionDigits = '', exponentText = '0'] = match;
  const magnitude = BigInt(integerDigits + fractionDigits);
  const scale = fractionDigits.length - Number(exponentText);
  const signed = sign === '-' ? -magnitude : magnitude;
  return scale >= 0 ? { units: signed, scale } : { units: signed * pow10(-scale), scale: 0 };
}

/**
 * Converts a double through its shortest round-trip decimal, which is the decimal the user
 * typed for every input within the D-15 precision (at most 2 fraction digits).
 */
export function exactFromNumber(value: number): ExactDecimal {
  if (!Number.isFinite(value)) throw new RangeError(`Not a finite number: ${String(value)}`);
  return exactFromString(String(value));
}

export function exactAdd(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  const aligned = alignScales(a, b);
  return { units: aligned.a + aligned.b, scale: aligned.scale };
}

export function exactNegate(value: ExactDecimal): ExactDecimal {
  return { units: -value.units, scale: value.scale };
}

export function exactSubtract(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  return exactAdd(a, exactNegate(b));
}

export function exactMultiply(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  return { units: a.units * b.units, scale: a.scale + b.scale };
}

export function exactAbs(value: ExactDecimal): ExactDecimal {
  return { units: value.units < 0n ? -value.units : value.units, scale: value.scale };
}

/** Returns a negative number, zero, or a positive number like a comparator. */
export function exactCompare(a: ExactDecimal, b: ExactDecimal): number {
  const aligned = alignScales(a, b);
  if (aligned.a < aligned.b) return -1;
  return aligned.a > aligned.b ? 1 : 0;
}

export function exactSum(values: readonly ExactDecimal[]): ExactDecimal {
  return values.reduce(exactAdd, { units: 0n, scale: 0 });
}

/** The fields of an Appliance that enter the energy formula (9.1). */
export interface EnergyInputs {
  readonly powerWatts: number;
  readonly hoursPerDay: number;
  readonly daysPerPeriod: number;
  readonly quantity: number;
}

/** Exact Energy (kWh) = (Power (W) × Hours per day × Days × Quantity) / 1000. */
export function exactApplianceEnergyKwh(inputs: EnergyInputs): ExactDecimal {
  const product = [inputs.hoursPerDay, inputs.daysPerPeriod, inputs.quantity].reduce(
    (accumulator, factor) => exactMultiply(accumulator, exactFromNumber(factor)),
    exactFromNumber(inputs.powerWatts)
  );
  return { units: product.units, scale: product.scale + 3 };
}

/** Exact Estimated_Cost = Energy (kWh) × Tariff per kWh. */
export function exactCost(energyKwh: ExactDecimal, tariffPerKwh: number): ExactDecimal {
  return exactMultiply(energyKwh, exactFromNumber(tariffPerKwh));
}

/**
 * Rounds half away from zero to `fractionDigits` and returns the result as an integer count of
 * 10^-fractionDigits units.
 */
export function roundHalfExpand(value: ExactDecimal, fractionDigits: number): bigint {
  if (value.scale <= fractionDigits) {
    return value.units * pow10(fractionDigits - value.scale);
  }
  const divisor = pow10(value.scale - fractionDigits);
  const magnitude = value.units < 0n ? -value.units : value.units;
  const quotient = magnitude / divisor;
  const rounded = 2n * (magnitude % divisor) >= divisor ? quotient + 1n : quotient;
  return value.units < 0n ? -rounded : rounded;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+$)/g, '.');
}

/**
 * Formats rounded units with `.` grouping and a `,` decimal separator. A value that rounds to
 * zero carries no sign (11.9).
 */
function formatRounded(units: bigint, fractionDigits: number): { sign: string; body: string } {
  const magnitude = (units < 0n ? -units : units).toString().padStart(fractionDigits + 1, '0');
  const integerDigits = magnitude.slice(0, magnitude.length - fractionDigits);
  const fraction = magnitude.slice(magnitude.length - fractionDigits);
  const body = groupThousands(integerDigits) + (fractionDigits > 0 ? `,${fraction}` : '');
  return { sign: units < 0n ? '-' : '', body };
}

/** Energy display string, for example `138,60 kWh` (11.3). */
export function formatExactEnergy(value: ExactDecimal): string {
  const { sign, body } = formatRounded(
    roundHalfExpand(value, DISPLAY_FRACTION_DIGITS.energy),
    DISPLAY_FRACTION_DIGITS.energy
  );
  return `${sign}${body} kWh`;
}

/** Cost display string without whitespace, for example `Rp207.900` or `-Rp90.000` (11.4, D-25). */
export function formatExactCost(value: ExactDecimal): string {
  const { sign, body } = formatRounded(
    roundHalfExpand(value, DISPLAY_FRACTION_DIGITS.cost),
    DISPLAY_FRACTION_DIGITS.cost
  );
  return `${sign}Rp${body}`;
}

/**
 * Exact distance from `value` to the nearest display rounding boundary, the point exactly
 * halfway between two adjacent displayable values at `fractionDigits` (39.5).
 */
export function distanceToRoundingBoundary(
  value: ExactDecimal,
  fractionDigits: number
): ExactDecimal {
  // One extra digit makes the halfway offset (half a display unit) an integer.
  const scale = Math.max(value.scale, fractionDigits) + 1;
  const units = (value.units < 0n ? -value.units : value.units) * pow10(scale - value.scale);
  const step = pow10(scale - fractionDigits);
  const offsetFromBoundary = (units % step) - step / 2n;
  return { units: offsetFromBoundary < 0n ? -offsetFromBoundary : offsetFromBoundary, scale };
}

/**
 * True when the exact `value` lies within `1e-13 × magnitude` of a display rounding boundary
 * (D-21, 37.10, 39.5). Property 43 skips such cases. `magnitude` is S: the exact value's own
 * magnitude, or `max(|Baseline value|, |simulated value|)` for differences and saved values.
 * An exact tie is at distance 0 and therefore always inside the window.
 */
export function isWithinRoundingWindow(
  value: ExactDecimal,
  fractionDigits: number,
  magnitude: ExactDecimal
): boolean {
  const window = exactAbs({
    units: magnitude.units,
    scale: magnitude.scale + WINDOW_SCALE_DIGITS,
  });
  return exactCompare(distanceToRoundingBoundary(value, fractionDigits), window) <= 0;
}
