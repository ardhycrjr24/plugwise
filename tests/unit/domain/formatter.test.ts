/**
 * Formatter tests (Task 12.3; requirements 11.2–11.12, 29.5, 29.8, 29.9, 29.11, 8.7, D-6, D-23,
 * D-25, A-51; design §4.6, §4.7, DP-4).
 *
 * Property 10 (validators and formatters are total) is NOT in this file. It is one test in
 * `validation-properties.test.ts` (its group 4 covers every format function), so that Property 10
 * keeps exactly one test and one tag. Properties 41 and 42 are at the end of this file;
 * Property 43 is in `exact-decimal.test.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  COST_FORMAT_OPTIONS,
  ENERGY_FORMAT_OPTIONS,
  FORMAT_LOCALE,
  NOT_APPLICABLE_TEXT,
  OUT_OF_RANGE_TEXT,
  PERCENTAGE_CHANGE_FORMAT_OPTIONS,
  POWER_FORMAT_OPTIONS,
  SCENARIO_DATE_FALLBACK_TEXT,
  SHARE_FORMAT_OPTIONS,
  formatCost,
  formatEnergy,
  formatLimitMessage,
  formatPercentageChange,
  formatPower,
  formatScenarioDate,
  formatShare,
  type FormattedValue,
} from '@/domain/formatting/format';
import type { CalculationLimit, OutOfRangeResult } from '@/domain/models/calculation';
import { MAX_COST_IDR, MAX_ENERGY_KWH } from '@/domain/models/limits';

import { roundHalfExpand, exactFromNumber } from '../../support/exact-decimal';

/** Minimum number of generated cases every property must have executed. */
const MIN_RUNS = 100;

type Format = (value: unknown) => FormattedValue;

const VALUE_FORMATTERS: readonly { name: string; format: Format; acceptsNull: boolean }[] = [
  { name: 'formatEnergy', format: formatEnergy, acceptsNull: false },
  { name: 'formatCost', format: formatCost, acceptsNull: false },
  { name: 'formatPercentageChange', format: formatPercentageChange, acceptsNull: true },
  { name: 'formatShare', format: formatShare, acceptsNull: false },
  { name: 'formatPower', format: formatPower, acceptsNull: false },
];

const ALL_LIMITS: readonly CalculationLimit[] = [
  'maxEnergyKwh',
  'maxCostIdr',
  'percentageNotFinite',
];

const FORBIDDEN_WORDS = ['NaN', 'Infinity', 'undefined', 'null'] as const;

function text(value: string): FormattedValue {
  return { kind: 'text', text: value };
}

function outOfRange(limit: CalculationLimit): OutOfRangeResult {
  return { kind: 'outOfRange', limit, field: 'totalEnergyKwh' };
}

// ---------------------------------------------------------------------------------------------
// Examples of 11.3 to 11.6 and design §4.6
// ---------------------------------------------------------------------------------------------

describe('formatEnergy (11.3, 11.8, 11.9)', () => {
  it.each([
    [15.6, '15,60 kWh'],
    [120, '120,00 kWh'],
    [138.6, '138,60 kWh'],
    [3, '3,00 kWh'],
    [-60, '-60,00 kWh'],
    [0, '0,00 kWh'],
    [-0, '0,00 kWh'],
    [-0.004, '0,00 kWh'],
    [0.004, '0,00 kWh'],
    [0.012, '0,01 kWh'],
    [0.125, '0,13 kWh'],
    [1.005, '1,01 kWh'],
    [-0.125, '-0,13 kWh'],
    [0.005, '0,01 kWh'],
    [-0.005, '-0,01 kWh'],
    [43_920_000, '43.920.000,00 kWh'],
    [MAX_ENERGY_KWH, '1.000.000.000,00 kWh'],
    [-MAX_ENERGY_KWH, '-1.000.000.000,00 kWh'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatEnergy(value)).toEqual(text(expected));
  });

  it('uses one U+0020 between the number and the unit', () => {
    const result = formatEnergy(15.6);
    expect(result.kind === 'text' && result.text.endsWith('\u0020kWh')).toBe(true);
  });
});

describe('formatCost (11.4, 11.8, 11.9, D-25)', () => {
  it.each([
    [207_900, 'Rp207.900'],
    [-90_000, '-Rp90.000'],
    [117_900, 'Rp117.900'],
    [117_899.99999999999, 'Rp117.900'],
    [27_900.000000000004, 'Rp27.900'],
    [0, 'Rp0'],
    [-0, 'Rp0'],
    [-0.4, 'Rp0'],
    [0.4, 'Rp0'],
    [2.5, 'Rp3'],
    [-2.5, '-Rp3'],
    [0.5, 'Rp1'],
    [-0.5, '-Rp1'],
    [65_880_000_000, 'Rp65.880.000.000'],
    [MAX_COST_IDR, 'Rp1.000.000.000.000'],
    [-MAX_COST_IDR, '-Rp1.000.000.000.000'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatCost(value)).toEqual(text(expected));
  });

  it('shows no minus sign for -0 (the "-Rp0" of signDisplay auto must not occur)', () => {
    expect(formatCost(-0)).toEqual(text('Rp0'));
    expect(formatCost(-0.4)).toEqual(text('Rp0'));
  });

  const sweep: readonly number[] = [
    0,
    -0,
    1,
    -1,
    0.4,
    -0.4,
    999,
    1000,
    207_900,
    -90_000,
    123_456_789,
    -123_456_789,
    65_880_000_000,
    MAX_COST_IDR,
    -MAX_COST_IDR,
    1e-7,
    Number.MIN_VALUE,
    1e21,
  ];

  it.each(sweep)('has no whitespace character of any kind in the output for %s', (value) => {
    const result = formatCost(value);
    expect(result.kind).toBe('text');
    if (result.kind === 'text') {
      expect(/\s/u.test(result.text)).toBe(false);
      expect(result.text.includes('\u00a0')).toBe(false);
      expect(result.text.includes('\u0020')).toBe(false);
      expect(/^-?Rp\d/u.test(result.text)).toBe(true);
    }
  });
});

describe('formatPercentageChange (11.5, 11.8, 11.9)', () => {
  it.each([
    [-43.290043290043, '-43,3%'],
    [-(60 / 138.6) * 100, '-43,3%'],
    [25, '+25,0%'],
    [0, '0,0%'],
    [-0, '0,0%'],
    [-0.04, '0,0%'],
    [0.04, '0,0%'],
    [0.285, '+0,3%'],
    [-43.25, '-43,3%'],
    [0.05, '+0,1%'],
    [-0.05, '-0,1%'],
    [0.3, '+0,3%'],
    [100, '+100,0%'],
    [-100, '-100,0%'],
    [1234.5, '+1.234,5%'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatPercentageChange(value)).toEqual(text(expected));
  });

  it('puts "%" directly after the last digit', () => {
    const result = formatPercentageChange(25);
    expect(result.kind === 'text' && /\d%$/u.test(result.text)).toBe(true);
  });
});

describe('formatShare (13.7, 14.2)', () => {
  it.each([
    [(120 / 138.6) * 100, '86,6%'],
    [(15.6 / 138.6) * 100, '11,3%'],
    [(3 / 138.6) * 100, '2,2%'],
    [100, '100,0%'],
    [0, '0,0%'],
    [-0, '0,0%'],
    [0.04, '0,0%'],
    [0.05, '0,1%'],
    [12.5, '12,5%'],
  ])('formats %s as %s (no "+" sign)', (value, expected) => {
    expect(formatShare(value)).toEqual(text(expected));
  });
});

describe('formatPower (11.6)', () => {
  it.each([
    [65, '65 W'],
    [7.5, '7,5 W'],
    [50_000, '50.000 W'],
    [0.1, '0,1 W'],
    [12.34, '12,34 W'],
    [12.345, '12,35 W'],
    [0.125, '0,13 W'],
    [1.005, '1,01 W'],
    [1000, '1.000 W'],
    [0.004, '0 W'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatPower(value)).toEqual(text(expected));
  });
});

describe('reference display strings (29.5, 29.8, 29.9, 29.11, 8.7)', () => {
  it('formats the reference Baseline, scenario and tariff values exactly', () => {
    expect(formatEnergy(120)).toEqual(text('120,00 kWh'));
    expect(formatEnergy(138.6)).toEqual(text('138,60 kWh'));
    expect(formatEnergy(-60)).toEqual(text('-60,00 kWh'));
    expect(formatPercentageChange((-60 / 138.6) * 100)).toEqual(text('-43,3%'));
    expect(formatCost(138.6 * 1500)).toEqual(text('Rp207.900'));
    expect(formatCost(-90_000)).toEqual(text('-Rp90.000'));
    expect(formatCost(117_900)).toEqual(text('Rp117.900'));
    expect(formatCost(0)).toEqual(text('Rp0'));
  });

  it('formats the Dashboard category totals of 29.11', () => {
    expect(formatEnergy(120)).toEqual(text('120,00 kWh'));
    expect(formatEnergy(15.6)).toEqual(text('15,60 kWh'));
    expect(formatEnergy(3)).toEqual(text('3,00 kWh'));
  });
});

// ---------------------------------------------------------------------------------------------
// Error, out-of-range and not-applicable results (11.10, 11.11, 11.12)
// ---------------------------------------------------------------------------------------------

describe('invalid input gives an error result (11.10)', () => {
  const invalidInputs: readonly unknown[] = [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    undefined,
    '',
    '12',
    '12,5',
    'abc',
    'NaN',
    'Infinity',
    true,
    false,
    10n,
    Symbol('value'),
    [],
    [1],
    {},
    { kind: 'text', text: '1' },
    'outOfRange',
    () => 1,
    new Date(0),
  ];

  describe.each(VALUE_FORMATTERS)('$name', ({ format }) => {
    it.each(invalidInputs.map((input) => [String(typeof input), input] as const))(
      'returns { kind: "error" } for a %s input without throwing',
      (_label, input) => {
        expect(format(input)).toEqual({ kind: 'error' });
      }
    );
  });

  it('returns error for null where null is not accepted', () => {
    for (const { format, acceptsNull } of VALUE_FORMATTERS) {
      if (!acceptsNull) expect(format(null)).toEqual({ kind: 'error' });
    }
  });

  it('never puts NaN, Infinity, undefined or null into any output text', () => {
    const outputs: string[] = [];
    for (const { format } of VALUE_FORMATTERS) {
      for (const input of [...invalidInputs, null, outOfRange('maxEnergyKwh'), 1, -1, 0]) {
        const result = format(input);
        if (result.kind !== 'error') outputs.push(result.text);
      }
    }
    for (const limit of ALL_LIMITS) outputs.push(formatLimitMessage(limit));
    expect(outputs.length).toBeGreaterThan(0);
    for (const output of outputs) {
      for (const word of FORBIDDEN_WORDS) expect(output).not.toContain(word);
    }
  });
});

describe('Out_Of_Range_Result (11.11)', () => {
  it('has the exact text "Too large to estimate accurately"', () => {
    expect(OUT_OF_RANGE_TEXT).toBe('Too large to estimate accurately');
  });

  describe.each(VALUE_FORMATTERS)('$name', ({ format }) => {
    it.each(ALL_LIMITS)('returns the out-of-range text for limit %s', (limit) => {
      const result = format(outOfRange(limit));
      expect(result).toEqual({ kind: 'outOfRange', text: OUT_OF_RANGE_TEXT });
      expect(/[\d%]|Rp|kWh|\bW\b/u.test(OUT_OF_RANGE_TEXT)).toBe(false);
    });
  });

  it('returns it for an Out_Of_Range_Result that carries optional ids', () => {
    const result: OutOfRangeResult = {
      kind: 'outOfRange',
      limit: 'maxCostIdr',
      field: 'applianceEstimatedCost',
      applianceId: 'a-1',
      category: 'Cooling',
    };
    for (const { format } of VALUE_FORMATTERS) {
      expect(format(result)).toEqual({ kind: 'outOfRange', text: OUT_OF_RANGE_TEXT });
    }
  });
});

describe('null Percentage_Change (11.12, D-10)', () => {
  it('returns notApplicable with the indicator text', () => {
    expect(formatPercentageChange(null)).toEqual({
      kind: 'notApplicable',
      text: NOT_APPLICABLE_TEXT,
    });
    expect(NOT_APPLICABLE_TEXT).toBe('N/A — baseline is zero');
  });

  it('is neither an error nor a numeric string', () => {
    const result = formatPercentageChange(null);
    expect(result.kind).not.toBe('error');
    expect(result.kind === 'notApplicable' && /\d/u.test(result.text)).toBe(false);
    for (const forbidden of ['0,0%', 'NaN%', '']) {
      expect(result.kind === 'notApplicable' && result.text === forbidden).toBe(false);
    }
  });

  it('is not accepted by the other four formatters', () => {
    for (const format of [formatEnergy, formatCost, formatShare, formatPower]) {
      expect(format(null)).toEqual({ kind: 'error' });
    }
  });
});

// ---------------------------------------------------------------------------------------------
// formatLimitMessage (39.3, D-25)
// ---------------------------------------------------------------------------------------------

describe('formatLimitMessage (39.3)', () => {
  it('states the energy limit as formatted by formatEnergy', () => {
    const message = formatLimitMessage('maxEnergyKwh');
    expect(message).toBe('Estimated energy exceeds the calculation limit of 1.000.000.000,00 kWh.');
    expect(message).toContain(
      (() => {
        const limitText = formatEnergy(MAX_ENERGY_KWH);
        return limitText.kind === 'text' ? limitText.text : '';
      })()
    );
  });

  it('states the cost limit as formatted by formatCost, with no whitespace after "Rp" (D-25)', () => {
    const message = formatLimitMessage('maxCostIdr');
    expect(message).toBe('Estimated cost exceeds the calculation limit of Rp1.000.000.000.000.');
    expect(/Rp\s/u.test(message)).toBe(false);
    expect(/Rp\d/u.test(message)).toBe(true);
    const limitText = formatCost(MAX_COST_IDR);
    expect(limitText.kind === 'text' && message.includes(limitText.text)).toBe(true);
  });

  it('describes the non-finite percentage guard without a limit value', () => {
    expect(formatLimitMessage('percentageNotFinite')).toBe(
      'The percentage change is too large to calculate.'
    );
  });

  it.each(ALL_LIMITS)('returns a non-empty text without forbidden words for %s', (limit) => {
    const message = formatLimitMessage(limit);
    expect(message.length).toBeGreaterThan(0);
    for (const word of FORBIDDEN_WORDS) expect(message).not.toContain(word);
  });
});

// ---------------------------------------------------------------------------------------------
// Currency whitespace is removed in exactly one place (D-25, design §4.6)
// ---------------------------------------------------------------------------------------------

const SRC_DIRECTORY = fileURLToPath(new URL('../../../src', import.meta.url));
const FORMATTING_DIRECTORY = `${SRC_DIRECTORY}/domain/formatting`;

/** Source text without block and line comments, so prose never counts as code. */
function readCode(path: string): string {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/^\s*\/\/.*$/gmu, '');
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/u.test(name))
    .map((name) => `${directory}/${name}`);
}

describe('stripCurrencySpace is the only currency post-processing (D-25, design §4.6)', () => {
  const formatCode = readCode(`${FORMATTING_DIRECTORY}/format.ts`);

  it('is defined once, is not exported, and is called from exactly one place', () => {
    expect(formatCode.match(/function stripCurrencySpace\(/gu)).toHaveLength(1);
    expect(formatCode).not.toMatch(/export\s+(?:function|const)\s+stripCurrencySpace/u);
    expect(formatCode).not.toMatch(/export\s*\{[^}]*stripCurrencySpace/u);
    // One definition plus one call.
    expect(formatCode.match(/stripCurrencySpace\(/gu)).toHaveLength(2);
  });

  it('is called only inside renderCost', () => {
    const renderCostBody = /function renderCost\([^)]*\): string \{([\s\S]*?)\n\}/u.exec(
      formatCode
    );
    expect(renderCostBody).not.toBeNull();
    expect(renderCostBody?.[1] ?? '').toContain('stripCurrencySpace(costFormat.format(value))');
    const withoutRenderCost = formatCode.replace(renderCostBody?.[0] ?? '', '');
    expect(withoutRenderCost.match(/stripCurrencySpace\(/gu)).toHaveLength(1);
  });

  it('is the only `.replace(` call in the formatting folder, and uses /\\s/gu', () => {
    const calls = sourceFiles(FORMATTING_DIRECTORY).flatMap((path) =>
      (readCode(path).match(/\.replace(?:All)?\(/gu) ?? []).map(() => path)
    );
    expect(calls).toHaveLength(1);
    expect(formatCode).toContain("return text.replace(/\\s/gu, '');");
  });

  it('is not referenced anywhere else under src/', () => {
    const referencing = sourceFiles(SRC_DIRECTORY).filter((path) =>
      readCode(path).includes('stripCurrencySpace')
    );
    expect(referencing).toEqual([`${FORMATTING_DIRECTORY}/format.ts`]);
  });
});

// ---------------------------------------------------------------------------------------------
// DP-4: decimal style plus "%" against `style: 'percent'`
// ---------------------------------------------------------------------------------------------

/**
 * `style: 'percent'` with the options of `formatPercentageChange`, fed `value / 100` (design
 * DP-4). The division is the extra binary rounding that DP-4 avoids, so the two forms are equal
 * except where `value / 100` moves a decimal tie across the rounding decision. Over all values
 * k / 1000 with |k / 1000| < 2000, the only differences are at ties whose second decimal is 5
 * (for example -1999.35); this test therefore compares away from ties and, separately, pins the
 * tie behaviour of the formatter itself to half away from zero on the decimal value.
 */
const percentStyle = new Intl.NumberFormat(FORMAT_LOCALE, {
  style: 'percent',
  minimumFractionDigits: PERCENTAGE_CHANGE_FORMAT_OPTIONS.minimumFractionDigits,
  maximumFractionDigits: PERCENTAGE_CHANGE_FORMAT_OPTIONS.maximumFractionDigits,
  signDisplay: PERCENTAGE_CHANGE_FORMAT_OPTIONS.signDisplay,
});

function percentStyleText(value: number): string {
  return percentStyle.format(value / 100);
}

function formattedText(result: FormattedValue): string {
  return result.kind === 'error' ? '<error>' : result.text;
}

describe('DP-4: decimal style plus "%" equals percent style (11.5, 11.9)', () => {
  it.each([-43.290043290043, 25, -0.04, 0, -0, 0.285, -43.25, 0.05, 12.34, -99.95, 1e-7, 1234.5])(
    'gives the same string as percent style for %s',
    (value) => {
      expect(formattedText(formatPercentageChange(value))).toBe(percentStyleText(value));
    }
  );

  it('gives the same string as percent style for values away from rounding ties', () => {
    let compared = 0;
    fc.assert(
      fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), (value) => {
        // Skip values whose tenth-of-a-percent position is within 1e-6 of a tie.
        const position = Math.abs(value) * 10;
        if (Math.abs(position - Math.floor(position) - 0.5) < 1e-6) return;
        compared += 1;
        expect(formattedText(formatPercentageChange(value)), `value ${value}`).toBe(
          percentStyleText(value)
        );
      }),
      { numRuns: 100 }
    );
    expect(compared).toBeGreaterThanOrEqual(MIN_RUNS - 5);
  });

  it('rounds decimal ties away from zero even where percent style would not (-1999.35)', () => {
    // Documented divergence: percent style receives -19.9935 (one more binary rounding).
    expect(formatPercentageChange(-1999.35)).toEqual(text('-1.999,4%'));
    expect(formatPercentageChange(1999.35)).toEqual(text('+1.999,4%'));
  });
});

// ---------------------------------------------------------------------------------------------
// Locale independence (11.2)
// ---------------------------------------------------------------------------------------------

type FormatModule = typeof import('@/domain/formatting/format');

/** Reference strings of 11.3 to 11.6 that every locale environment must reproduce. */
function referenceStrings(module: FormatModule): readonly string[] {
  return [
    module.formatEnergy(1234567.891),
    module.formatCost(207_900),
    module.formatCost(-90_000),
    module.formatPercentageChange(-43.290043),
    module.formatShare(86.58),
    module.formatPower(50_000),
  ].map(formattedText);
}

const EXPECTED_REFERENCE_STRINGS = [
  '1.234.567,89 kWh',
  'Rp207.900',
  '-Rp90.000',
  '-43,3%',
  '86,6%',
  '50.000 W',
];

describe('locale independence (11.2)', () => {
  const originalEnvironment = { LANG: process.env.LANG, LC_ALL: process.env.LC_ALL };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('(a) creates every Intl.NumberFormat at module load with the explicit locale id-ID', async () => {
    const spy = vi.spyOn(Intl, 'NumberFormat');
    vi.resetModules();
    const loaded = await import('@/domain/formatting/format');
    const calls = spy.mock.calls.map(([locales, options]) => ({ locales, options }));
    spy.mockRestore();

    expect(loaded.FORMAT_LOCALE).toBe('id-ID');
    expect(calls).toEqual([
      { locales: 'id-ID', options: ENERGY_FORMAT_OPTIONS },
      { locales: 'id-ID', options: COST_FORMAT_OPTIONS },
      { locales: 'id-ID', options: PERCENTAGE_CHANGE_FORMAT_OPTIONS },
      { locales: 'id-ID', options: SHARE_FORMAT_OPTIONS },
      { locales: 'id-ID', options: POWER_FORMAT_OPTIONS },
    ]);
    expect(referenceStrings(loaded)).toEqual(EXPECTED_REFERENCE_STRINGS);
  });

  it('the guard is meaningful: a formatter without an explicit locale would differ', () => {
    const energyOptions = { ...ENERGY_FORMAT_OPTIONS };
    expect(new Intl.NumberFormat('en-US', energyOptions).format(1234567.891)).toBe('1,234,567.89');
    expect(new Intl.NumberFormat('de-DE', energyOptions).format(1234567.891)).toBe('1.234.567,89');
    expect(new Intl.NumberFormat('id-ID', energyOptions).format(1234567.891)).toBe('1.234.567,89');
    expect(new Intl.NumberFormat('en-US', COST_FORMAT_OPTIONS).format(207_900)).not.toBe(
      new Intl.NumberFormat('id-ID', COST_FORMAT_OPTIONS).format(207_900)
    );
  });

  // The Intl default locale is read from the environment when the process starts, so changing
  // LANG inside a running process does not change `Intl` defaults. This in-process run therefore
  // proves that a fresh module load under each LANG value yields the same strings and that the
  // module does not read the environment; the real guard against a default-locale dependency is
  // the explicit 'id-ID' argument, which test (a) proves for every instance.
  it.each(['en_US.UTF-8', 'de_DE.UTF-8'])(
    '(b) gives identical strings after a fresh module load under LANG=%s',
    async (locale) => {
      process.env.LANG = locale;
      process.env.LC_ALL = locale;
      vi.resetModules();
      const loaded = await import('@/domain/formatting/format');
      expect(referenceStrings(loaded)).toEqual(EXPECTED_REFERENCE_STRINGS);
      expect(formatEnergy(138.6)).toEqual(loaded.formatEnergy(138.6));
    }
  );
});

// ---------------------------------------------------------------------------------------------
// Shared helpers for the properties below
// ---------------------------------------------------------------------------------------------

/** The 11.7 parse procedure: strip "Rp", spaces, unit, "%", "+" and ".", then "," becomes ".". */
function parseFormatted(formatted: string): number {
  return Number(
    formatted
      .replace(/Rp|\u00a0|\u0020|kWh|W|%|\+/gu, '')
      .replace(/\./gu, '')
      .replace(',', '.')
  );
}

/** Units of 10^-digits as an exact decimal text converted by `Number`, like the parse procedure. */
function unitsToNumber(units: bigint, fractionDigits: number): number {
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(fractionDigits + 1, '0');
  const integerPart = digits.slice(0, digits.length - fractionDigits);
  const fractionPart = digits.slice(digits.length - fractionDigits);
  const decimal = fractionDigits > 0 ? `${integerPart}.${fractionPart}` : integerPart;
  return Number(`${negative ? '-' : ''}${decimal}`);
}

/** Input rounded half away from zero, on `String(value)`, to `fractionDigits` (11.8). */
function expectedRounded(value: number, fractionDigits: number): number {
  return unitsToNumber(roundHalfExpand(exactFromNumber(value), fractionDigits), fractionDigits);
}

/**
 * Values of magnitude at most `max`: any double in range, decimals with 1 to 4 fraction digits
 * (which hit many exact decimal ties such as 0.125 or 2.5), and the bounds.
 */
function arbBoundedValue(max: number, minimum = -max): fc.Arbitrary<number> {
  const inRange = (value: number): boolean => value >= minimum && value <= max;
  return fc
    .oneof(
      fc.double({ min: minimum, max, noNaN: true }),
      fc.integer({ min: -10_000_000, max: 10_000_000 }).map((n) => n / 10_000),
      fc.integer({ min: -10_000_000, max: 10_000_000 }).map((n) => n / 1000),
      fc.integer({ min: -10_000_000, max: 10_000_000 }).map((n) => n / 100),
      fc.integer({ min: -10_000_000, max: 10_000_000 }).map((n) => n / 2),
      fc.double({ min: minimum, max, noNaN: true }).map((n) => Math.round(n * 1000) / 1000),
      fc.constantFrom(minimum, max, 0, -0, 0.5, 2.5, 0.125, 1.005, 0.285)
    )
    .filter(inRange);
}

function formattedTextOrFail(result: FormattedValue, context: string): string {
  expect(result.kind, context).toBe('text');
  return formattedText(result);
}

// ---------------------------------------------------------------------------------------------
// Property 41
// ---------------------------------------------------------------------------------------------

describe('Property 41: Format round trip', () => {
  // Feature: plugwise, Property 41: Format round trip
  // **Validates: Requirements 11.7, 11.8**
  it('parsing every formatted string returns the input rounded half away from zero', () => {
    const counts = { energy: 0, cost: 0, percentageChange: 0, share: 0, power: 0 };
    const arbCase = fc.record({
      energy: arbBoundedValue(MAX_ENERGY_KWH),
      cost: arbBoundedValue(MAX_COST_IDR),
      percentageChange: arbBoundedValue(1e6),
      share: arbBoundedValue(100, 0),
      power: arbBoundedValue(50_000, 0.001),
    });
    let runs = 0;
    fc.assert(
      fc.property(arbCase, (input) => {
        runs += 1;
        const context = fc.stringify(input);
        const rows = [
          ['energy', formatEnergy(input.energy), input.energy, 2],
          ['cost', formatCost(input.cost), input.cost, 0],
          [
            'percentageChange',
            formatPercentageChange(input.percentageChange),
            input.percentageChange,
            1,
          ],
          ['share', formatShare(input.share), input.share, 1],
          ['power', formatPower(input.power), input.power, 2],
        ] as const;
        for (const [kind, result, value, digits] of rows) {
          const formatted = formattedTextOrFail(result, `${kind} of ${context}`);
          // 0 and -0 compare equal under ===, as 11.7 requires.
          expect(
            parseFormatted(formatted) === expectedRounded(value, digits),
            `${kind} ${value} -> ${formatted}`
          ).toBe(true);
          if (kind === 'cost') {
            expect(/\s/u.test(formatted), `cost ${value} -> ${formatted}`).toBe(false);
          }
          counts[kind] += 1;
        }
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    for (const count of Object.values(counts)) expect(count).toBeGreaterThanOrEqual(MIN_RUNS);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 42
// ---------------------------------------------------------------------------------------------

describe('Property 42: Values that round to zero carry no sign', () => {
  // Feature: plugwise, Property 42: Values that round to zero carry no sign
  // **Validates: Requirements 11.9**
  it('has neither "+" nor "-" when the magnitude is below half of the last displayed digit', () => {
    /** Strictly below half a display unit, either sign, including both zeros. */
    const arbBelowHalf = (halfUnit: number): fc.Arbitrary<number> =>
      fc
        .oneof(
          fc.double({ min: -halfUnit, max: halfUnit, noNaN: true }),
          fc.double({ min: 0, max: 1, noNaN: true }).map((fraction) => fraction * halfUnit),
          fc.double({ min: 0, max: 1, noNaN: true }).map((fraction) => -fraction * halfUnit),
          fc.constantFrom(
            0,
            -0,
            Number.MIN_VALUE,
            -Number.MIN_VALUE,
            halfUnit * 0.999999,
            -halfUnit * 0.999999
          )
        )
        .filter((value) => Math.abs(value) < halfUnit);
    const arbCase = fc.record({
      energy: arbBelowHalf(0.005),
      cost: arbBelowHalf(0.5),
      percentageChange: arbBelowHalf(0.05),
      share: arbBelowHalf(0.05),
      power: arbBelowHalf(0.005),
    });
    let runs = 0;
    let negativeInputs = 0;
    fc.assert(
      fc.property(arbCase, (input) => {
        runs += 1;
        const context = fc.stringify(input);
        const rows = [
          ['formatEnergy', formatEnergy(input.energy), '0,00 kWh', input.energy],
          ['formatCost', formatCost(input.cost), 'Rp0', input.cost],
          [
            'formatPercentageChange',
            formatPercentageChange(input.percentageChange),
            '0,0%',
            input.percentageChange,
          ],
          ['formatShare', formatShare(input.share), '0,0%', input.share],
          ['formatPower', formatPower(input.power), '0 W', input.power],
        ] as const;
        for (const [name, result, zeroText, value] of rows) {
          const formatted = formattedTextOrFail(result, `${name} of ${context}`);
          expect(formatted.includes('-'), `${name}(${value}) -> ${formatted}`).toBe(false);
          expect(formatted.includes('+'), `${name}(${value}) -> ${formatted}`).toBe(false);
          expect(formatted, `${name}(${value})`).toBe(zeroText);
          if (value < 0 || Object.is(value, -0)) negativeInputs += 1;
        }
      }),
      { numRuns: 100 }
    );
    expect(runs).toBeGreaterThanOrEqual(MIN_RUNS);
    // Negative values and -0 are the interesting inputs; make sure the generator reaches them.
    expect(negativeInputs).toBeGreaterThan(0);
  });
});

describe('formatScenarioDate (DP-28, 17.7, 18.1)', () => {
  /** An ISO string for a local wall-clock time, so the expected text does not depend on the zone. */
  const isoOfLocal = (
    year: number,
    monthIndex: number,
    day: number,
    hour: number,
    minute: number
  ): string => new Date(year, monthIndex, day, hour, minute).toISOString();
  it('formats local time as YYYY-MM-DD HH:mm', () => {
    expect(formatScenarioDate(isoOfLocal(2026, 10, 21, 14, 35))).toBe('2026-11-21 14:35');
  });
  it('zero-pads month, day, hour and minute', () => {
    expect(formatScenarioDate(isoOfLocal(2026, 2, 4, 5, 6))).toBe('2026-03-04 05:06');
  });
  it('shows local midnight as 00:00 and drops seconds and milliseconds', () => {
    expect(formatScenarioDate(isoOfLocal(2026, 0, 1, 0, 0))).toBe('2026-01-01 00:00');
    const withSeconds = new Date(2026, 0, 1, 23, 59, 59, 999).toISOString();
    expect(formatScenarioDate(withSeconds)).toBe('2026-01-01 23:59');
  });
  it('rolls over the year boundary in local time', () => {
    expect(formatScenarioDate(isoOfLocal(2025, 11, 31, 23, 59))).toBe('2025-12-31 23:59');
    expect(formatScenarioDate(isoOfLocal(2026, 0, 1, 0, 0))).toBe('2026-01-01 00:00');
  });
  it('pads a year below 1000 to four digits', () => {
    const early = new Date(2000, 0, 1, 12, 0);
    early.setFullYear(5);
    expect(formatScenarioDate(early.toISOString())).toBe('0005-01-01 12:00');
  });
  it.each(['', 'not a date', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z'])(
    'returns the fixed fallback text for the unreadable value %j',
    (value) => {
      expect(formatScenarioDate(value)).toBe(SCENARIO_DATE_FALLBACK_TEXT);
      expect(SCENARIO_DATE_FALLBACK_TEXT).toBe('Date unavailable');
    }
  );
  describe('in pinned time zones', () => {
    const ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Jakarta', 'Pacific/Kiritimati'] as const;
    // One instant, 2026-01-01T00:30Z, in January (no daylight saving) for each zone.
    const EXPECTED: Readonly<Record<(typeof ZONES)[number], string>> = {
      UTC: '2026-01-01 00:30',
      'America/Los_Angeles': '2025-12-31 16:30',
      'Asia/Jakarta': '2026-01-01 07:30',
      'Pacific/Kiritimati': '2026-01-01 14:30',
    };
    const setZone = (zone: string | undefined): void => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    };
    /** True when assigning `process.env.TZ` at run time changes `Date` in this worker. */
    const isZoneHonored = ((): boolean => {
      const original = process.env.TZ;
      try {
        const offsets = ZONES.map((zone) => {
          setZone(zone);
          return new Date(2026, 0, 1).getTimezoneOffset();
        });
        return new Set(offsets).size === offsets.length;
      } finally {
        setZone(original);
      }
    })();
    const originalZone = process.env.TZ;
    afterEach(() => {
      setZone(originalZone);
    });
    it.skipIf(!isZoneHonored).each(ZONES)('shows the local time of %s', (zone) => {
      setZone(zone);
      expect(formatScenarioDate('2026-01-01T00:30:00.000Z')).toBe(EXPECTED[zone]);
    });
  });
});
