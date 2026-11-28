import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  parseDecimalInput,
  type DecimalInputErrorKind,
  type DecimalInputResult,
} from '@/domain/validation/decimal-input';

import { arbDecimalText, PROPERTY_NUM_RUNS } from '../../support/arbitraries';

/** Independent oracle: the outcome the six ordered checks of 6.11 prescribe. */
type Expected = { readonly ok: true; readonly value: number } | DecimalInputErrorKind;

// arbDecimalText only pads with these four characters, all of which String.prototype.trim removes.
const OUTER_WHITESPACE = /^[ \t\n\u00a0]+|[ \t\n\u00a0]+$/g;
const DIGITS = /^[0-9]+$/;

function expectedOutcome(raw: string, isInteger: boolean): Expected {
  const trimmed = raw.replace(OUTER_WHITESPACE, '');
  if (trimmed === '') return 'required';

  const parts = trimmed.split(/[.,]/);
  const isDecimalText = parts.length <= 2 && parts.every((part) => DIGITS.test(part));
  if (!isDecimalText) return 'notANumber';

  const [whole = '', fraction] = parts;
  const hasSeparator = fraction !== undefined;
  if (
    hasSeparator &&
    fraction.length === 3 &&
    whole.length >= 1 &&
    whole.length <= 3 &&
    whole[0] !== '0'
  ) {
    return 'ambiguousNumber';
  }
  if (isInteger && hasSeparator) return 'notWholeNumber';
  if (hasSeparator && fraction.length > 2) return 'tooManyDecimalPlaces';
  return { ok: true, value: Number(trimmed.replace(',', '.')) };
}

function describeResult(result: DecimalInputResult): string {
  return result.ok ? `value ${String(result.value)}` : result.kind;
}

describe('Property 48: decimal text parsing', () => {
  // Feature: plugwise, Property 48: Decimal text parsing follows the 6.11 check order
  // **Validates: Requirements 6.11**
  it('follows the 6.11 check order and round-trips numbers with at most 2 decimal places', () => {
    expect(PROPERTY_NUM_RUNS).toBe(100);

    let orderRuns = 0;
    fc.assert(
      fc.property(arbDecimalText, fc.boolean(), (raw, isInteger) => {
        orderRuns += 1;
        const context = `raw=${JSON.stringify(raw)} isInteger=${String(isInteger)}`;
        const options = { isInteger, fieldLabel: 'Field' };

        const result = parseDecimalInput(raw, options);
        const expected = expectedOutcome(raw, isInteger);
        const actual: Expected = result.ok ? { ok: true, value: result.value } : result.kind;

        expect(actual, `${context} got ${describeResult(result)}`).toStrictEqual(expected);
        // A rejected text yields no numeric value.
        if (!result.ok) {
          expect('value' in result, context).toBe(false);
          expect(result.message, context).not.toBe('');
        }
        // Deterministic: the same text gives the same outcome.
        expect(parseDecimalInput(raw, options), context).toStrictEqual(result);
      }),
      { numRuns: 100 }
    );
    expect(orderRuns).toBeGreaterThanOrEqual(100);

    // Any non-negative number with at most 2 decimal places, written with `.` or `,` and no
    // grouping, parses back to the same number.
    let roundTripRuns = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000_000_000 }),
        fc.constantFrom('.', ','),
        fc.constantFrom<0 | 1 | 2>(0, 1, 2),
        (hundredths, separator, fractionDigits) => {
          roundTripRuns += 1;
          // Keep only as many fraction digits as the number needs plus optional trailing zeros.
          const value =
            fractionDigits === 0
              ? Math.floor(hundredths / 100)
              : fractionDigits === 1
                ? Math.floor(hundredths / 10) / 10
                : hundredths / 100;
          const whole = Math.floor(hundredths / 100);
          const fractionText = String(hundredths % 100).padStart(2, '0');
          const text =
            fractionDigits === 0
              ? String(whole)
              : `${String(whole)}${separator}${
                  fractionDigits === 1 ? fractionText.slice(0, 1) : fractionText
                }`;
          const context = `text=${JSON.stringify(text)} expected=${String(value)}`;

          const result = parseDecimalInput(text, { isInteger: false, fieldLabel: 'Field' });
          expect(result, context).toStrictEqual({ ok: true, value });

          const integerResult = parseDecimalInput(text, { isInteger: true, fieldLabel: 'Field' });
          if (fractionDigits === 0) {
            expect(integerResult, context).toStrictEqual({ ok: true, value });
          } else {
            expect(integerResult.ok, context).toBe(false);
          }
        }
      ),
      { numRuns: 100 }
    );
    expect(roundTripRuns).toBeGreaterThanOrEqual(100);
  });
});
