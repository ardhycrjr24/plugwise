/**
 * Parsing of decimal text typed into a form field (requirement 6.11, design §10.2, D-16).
 */

import { trimText } from './text';

export type DecimalInputErrorKind =
  'required' | 'notANumber' | 'ambiguousNumber' | 'notWholeNumber' | 'tooManyDecimalPlaces';

export type DecimalInputResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly kind: DecimalInputErrorKind; readonly message: string };

/** Glossary Decimal_Text: digits with at most one `.` or `,` separator between digit runs. */
export const DECIMAL_TEXT = /^[0-9]+([.,][0-9]+)?$/;

/** Step 3 of 6.11: one to three leading digits, a separator and exactly three digits. */
export const AMBIGUOUS_GROUPED = /^[1-9][0-9]{0,2}[.,][0-9]{3}$/;

const SEPARATOR = /[.,]/;
const MAX_DECIMAL_PLACES = 2;

function reject(kind: DecimalInputErrorKind, message: string): DecimalInputResult {
  return { ok: false, kind, message };
}

/**
 * Parses form text into a number. The text is trimmed (including U+00A0), then the checks run in
 * this order and only the first failure is reported:
 *
 * 1. empty → `required`
 * 2. not Decimal_Text → `notANumber`
 * 3. matches AMBIGUOUS_GROUPED → `ambiguousNumber`
 * 4. integer field with a separator → `notWholeNumber`
 * 5. more than two digits after the separator → `tooManyDecimalPlaces`
 * 6. replace the separator with `.` and convert with `Number`
 *
 * `.` and `,` are never read as thousands separators: `1.500` and `1,500` are ambiguous, so the
 * user has to choose between 1500 and 1,5. Step 3 runs before step 4 so `1,500` in an integer
 * field reports the ambiguity. Step 6 stops at the conversion: the range rules of 6.4–6.9 and
 * 8.1–8.4 belong to the value layer, which the caller applies to `value`. The result depends only
 * on the text (no locale, clock or browser API) and a rejected text never yields a number.
 *
 * @param raw - text as typed by the user
 * @param options - `isInteger` for whole-number fields; `fieldLabel` is used in messages
 */
export function parseDecimalInput(
  raw: string,
  options: { readonly isInteger: boolean; readonly fieldLabel: string }
): DecimalInputResult {
  const { isInteger, fieldLabel } = options;
  const text = trimText(raw);

  if (text === '') {
    return reject('required', `${fieldLabel} is required.`);
  }
  if (!DECIMAL_TEXT.test(text)) {
    return reject('notANumber', `${fieldLabel} must be a number, for example 7,5 or 7.5.`);
  }
  if (AMBIGUOUS_GROUPED.test(text)) {
    return reject(
      'ambiguousNumber',
      `${fieldLabel} is ambiguous. Enter the number without a thousands separator: 1500 for one thousand five hundred, or 1,5 for one and a half.`
    );
  }

  const separatorMatch = SEPARATOR.exec(text);
  if (isInteger && separatorMatch !== null) {
    return reject('notWholeNumber', `${fieldLabel} must be a whole number.`);
  }
  if (separatorMatch !== null) {
    const decimalPlaces = text.length - separatorMatch.index - 1;
    if (decimalPlaces > MAX_DECIMAL_PLACES) {
      return reject(
        'tooManyDecimalPlaces',
        `${fieldLabel} can have at most ${MAX_DECIMAL_PLACES} decimal places.`
      );
    }
  }

  return { ok: true, value: Number(text.replace(',', '.')) };
}
