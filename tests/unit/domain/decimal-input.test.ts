import { describe, expect, it } from 'vitest';
import {
  AMBIGUOUS_GROUPED,
  DECIMAL_TEXT,
  parseDecimalInput,
  type DecimalInputErrorKind,
  type DecimalInputResult,
} from '@/domain/validation/decimal-input';

const DEFAULT_LABEL = 'Power (W)';

function parse(raw: string, isInteger = false, fieldLabel = DEFAULT_LABEL): DecimalInputResult {
  return parseDecimalInput(raw, { isInteger, fieldLabel });
}

/** Message templates of design §10.2, parameterised by the field label. */
const messages = {
  required: (label: string): string => `${label} is required.`,
  notANumber: (label: string): string => `${label} must be a number, for example 7,5 or 7.5.`,
  ambiguousNumber: (label: string): string =>
    `${label} is ambiguous. Enter the number without a thousands separator: 1500 for one thousand five hundred, or 1,5 for one and a half.`,
  notWholeNumber: (label: string): string => `${label} must be a whole number.`,
  tooManyDecimalPlaces: (label: string): string => `${label} can have at most 2 decimal places.`,
} as const satisfies Record<DecimalInputErrorKind, (label: string) => string>;

function expectValid(raw: string, isInteger: boolean, expected: number): void {
  const result = parse(raw, isInteger);
  expect(result).toEqual({ ok: true, value: expected });
  if (result.ok) {
    expect(result.value).toBe(expected);
    expect(Number.isFinite(result.value)).toBe(true);
  }
}

function expectRejected(
  raw: string,
  isInteger: boolean,
  kind: DecimalInputErrorKind,
  label = DEFAULT_LABEL
): void {
  const result = parse(raw, isInteger, label);
  expect(result.ok).toBe(false);
  expect(Object.keys(result).sort()).toEqual(['kind', 'message', 'ok']);
  // No number is produced for a rejected input (37.12).
  expect('value' in result).toBe(false);
  if (!result.ok) {
    expect(result.kind).toBe(kind);
    expect(result.message).toBe(messages[kind](label));
  }
}

// [input, isInteger, expected value]
type ValidCase = readonly [string, boolean, number];
// [input, isInteger]
type RejectedCase = readonly [string, boolean];

describe('parseDecimalInput: requirement 37.12 cases', () => {
  // 37.12 valid cases, in the order of the requirement.
  const valid: readonly ValidCase[] = [
    ['7,5', false, 7.5],
    ['7.5', false, 7.5],
    [' 12 ', false, 12],
    ['0,01', false, 0.01],
    ['007', false, 7],
    ['1500', false, 1500],
    ['1.50', false, 1.5],
  ];
  it.each(valid)('valid %j (integer field: %s) → %s', (raw, isInteger, expected) => {
    expectValid(raw, isInteger, expected);
  });

  // 37.12 not-a-number cases.
  const notANumber: readonly RejectedCase[] = [
    ['-1', false],
    ['+1', false],
    ['1e3', false],
    ['1 000', false],
    ['1.2.3', false],
    ['1,2,3', false],
    ['1.234,56', false],
    ['.5', false],
    ['5.', false],
    ['12abc', false],
  ];
  it.each(notANumber)('notANumber %j (integer field: %s)', (raw, isInteger) => {
    expectRejected(raw, isInteger, 'notANumber');
  });

  // 37.12 ambiguous cases.
  const ambiguous: readonly RejectedCase[] = [
    ['1.500', false],
    ['1,500', false],
    ['12.345', false],
    ['999,000', false],
  ];
  it.each(ambiguous)('ambiguousNumber %j (integer field: %s)', (raw, isInteger) => {
    expectRejected(raw, isInteger, 'ambiguousNumber');
  });

  // 37.12 too-many-decimal-places cases.
  const tooMany: readonly RejectedCase[] = [
    ['0,123', false],
    ['1234,567', false],
  ];
  it.each(tooMany)('tooManyDecimalPlaces %j (integer field: %s)', (raw, isInteger) => {
    expectRejected(raw, isInteger, 'tooManyDecimalPlaces');
  });

  // 37.12 whole-number errors for `quantity` (integer field).
  it.each(['1,5', '1.0'])('notWholeNumber %j for quantity', (raw) => {
    expectRejected(raw, true, 'notWholeNumber', 'Quantity');
  });

  // 37.12 empty and whitespace-only text.
  it.each(['', ' '])('required for %j', (raw) => {
    expectRejected(raw, false, 'required');
    expectRejected(raw, true, 'required');
  });
});

describe('parseDecimalInput: extra cases of design §10.2', () => {
  const valid: readonly ValidCase[] = [
    ['0,5', false, 0.5],
    ['12.5', false, 12.5],
    ['0.1', false, 0.1],
    ['24', false, 24],
  ];
  it.each(valid)('valid %j → %s', (raw, isInteger, expected) => {
    expectValid(raw, isInteger, expected);
  });

  it.each(['abc', '+5'])('notANumber %j', (raw) => {
    expectRejected(raw, false, 'notANumber');
  });

  it('999,999 is ambiguousNumber', () => {
    expectRejected('999,999', false, 'ambiguousNumber');
  });

  it('0.500 is tooManyDecimalPlaces because of the leading zero', () => {
    expectRejected('0.500', false, 'tooManyDecimalPlaces');
  });

  it('a single space is required', () => {
    expectRejected(' ', false, 'required');
  });
});

describe('parseDecimalInput: valid values', () => {
  const valid: readonly ValidCase[] = [
    ['12,5', false, 12.5],
    ['0.05', false, 0.05],
    ['10', false, 10],
    ['100', true, 100],
    ['007', true, 7],
    ['0', false, 0],
    ['999.99', false, 999.99],
    ['1000.99', false, 1000.99],
    ['1234,5', false, 1234.5],
    ['50000', false, 50000],
  ];
  it.each(valid)('%j (integer field: %s) → %s', (raw, isInteger, expected) => {
    expectValid(raw, isInteger, expected);
  });

  it('gives the same value for comma and dot', () => {
    const comma = parse('7,5');
    const dot = parse('7.5');
    expect(comma).toEqual(dot);
  });
});

describe('parseDecimalInput: order of the six checks (6.11)', () => {
  const cases: readonly (readonly [string, string, boolean, DecimalInputErrorKind])[] = [
    ['required before anything else (integer)', '', true, 'required'],
    ['ambiguous before whole number: 1,500 integer', '1,500', true, 'ambiguousNumber'],
    ['ambiguous before whole number: 12.345 integer', '12.345', true, 'ambiguousNumber'],
    ['ambiguous decimal 1.500', '1.500', false, 'ambiguousNumber'],
    ['0.500 decimal field fails step 5', '0.500', false, 'tooManyDecimalPlaces'],
    ['0.500 integer field fails step 4', '0.500', true, 'notWholeNumber'],
    ['not a number before ambiguous: 1.234,56', '1.234,56', false, 'notANumber'],
    ['not a number before whole number: 1.2.3 integer', '1.2.3', true, 'notANumber'],
    ['whole number before decimal places: 1,5 integer', '1,5', true, 'notWholeNumber'],
    ['whole number before decimal places: 1,2345 integer', '1,2345', true, 'notWholeNumber'],
    ['decimal places: 1.2345', '1.2345', false, 'tooManyDecimalPlaces'],
    ['four leading digits are not ambiguous: 1234,567', '1234,567', false, 'tooManyDecimalPlaces'],
    ['four leading digits integer field: 1234,567', '1234,567', true, 'notWholeNumber'],
  ];
  it.each(cases)('%s', (_name, raw, isInteger, kind) => {
    expectRejected(raw, isInteger, kind);
  });
});

describe('parseDecimalInput: whitespace', () => {
  it.each([
    ['  7,5  ', 7.5],
    ['\u00A07,5\u00A0', 7.5],
    ['\t12\n', 12],
    ['\r\n7.5\r\n', 7.5],
  ] as const)('trims %j', (raw, expected) => {
    expectValid(raw, false, expected);
  });

  it.each(['', '   ', '\t', '\u00A0', '\r\n', ' \t\u00A0\r\n '])(
    'whitespace-only %j is required',
    (raw) => {
      expectRejected(raw, false, 'required');
    }
  );

  it.each(['1 000', '7 ,5', '7, 5', '1\u00A0000', '1\t5'])(
    'interior whitespace %j is notANumber',
    (raw) => {
      expectRejected(raw, false, 'notANumber');
    }
  );
});

describe('parseDecimalInput: separators', () => {
  it.each(['1,2,3', '1.2.3', '1.234,56', '1,234.56', '.5', ',5', '5.', '5,', '.', ',', '1..5'])(
    '%j is notANumber',
    (raw) => {
      expectRejected(raw, false, 'notANumber');
    }
  );

  it.each(['7,25', '7.25', '0,05', '0.99'])('two decimal digits %j are accepted', (raw) => {
    expect(parse(raw).ok).toBe(true);
  });

  it.each([
    ['999.999', 'ambiguousNumber'],
    ['100.000', 'ambiguousNumber'],
    ['1,000', 'ambiguousNumber'],
    ['1000.999', 'tooManyDecimalPlaces'],
    ['0.999', 'tooManyDecimalPlaces'],
    ['0.000', 'tooManyDecimalPlaces'],
    ['01.500', 'tooManyDecimalPlaces'],
    ['1.5000', 'tooManyDecimalPlaces'],
    ['1.123456', 'tooManyDecimalPlaces'],
  ] as const)('three or more decimals: %j is %s', (raw, kind) => {
    expectRejected(raw, false, kind);
  });
});

describe('parseDecimalInput: disallowed formats are notANumber', () => {
  it.each([
    '-5',
    '+5',
    '1e3',
    '1E3',
    '12abc',
    'abc',
    '0x10',
    'Infinity',
    'NaN',
    '٣',
    '１２',
    '1_000',
    "1'000",
    '12 %',
  ])('%j', (raw) => {
    expectRejected(raw, false, 'notANumber');
    expectRejected(raw, true, 'notANumber');
  });
});

describe('parseDecimalInput: messages', () => {
  const labels = [
    'Power (W)',
    'Hours per day',
    'Days',
    'Quantity',
    'Tariff',
    'Daya listrik (Watt) é',
  ] as const;

  const kindInputs: readonly (readonly [DecimalInputErrorKind, string, boolean])[] = [
    ['required', '', false],
    ['notANumber', 'abc', false],
    ['ambiguousNumber', '1.500', false],
    ['notWholeNumber', '1,5', true],
    ['tooManyDecimalPlaces', '0.123', false],
  ];

  describe.each(labels)('label %j', (label) => {
    it.each(kindInputs)('%s message', (kind, raw, isInteger) => {
      expectRejected(raw, isInteger, kind, label);
    });
  });

  // Literal example messages of design §10.2.
  it('matches the literal examples of design §10.2', () => {
    const cases: readonly (readonly [string, boolean, string, string])[] = [
      ['', false, 'Power (W)', 'Power (W) is required.'],
      ['1e3', false, 'Power (W)', 'Power (W) must be a number, for example 7,5 or 7.5.'],
      [
        '1.500',
        false,
        'Power (W)',
        'Power (W) is ambiguous. Enter the number without a thousands separator: 1500 for one thousand five hundred, or 1,5 for one and a half.',
      ],
      ['1,5', true, 'Quantity', 'Quantity must be a whole number.'],
      ['0,123', false, 'Power (W)', 'Power (W) can have at most 2 decimal places.'],
    ];
    for (const [raw, isInteger, label, message] of cases) {
      const result = parse(raw, isInteger, label);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toBe(message);
      }
    }
  });
});

describe('DECIMAL_TEXT and AMBIGUOUS_GROUPED', () => {
  it('DECIMAL_TEXT matches digits with at most one separator between digit runs', () => {
    for (const text of ['0', '007', '7,5', '7.5', '1234.567']) {
      expect(DECIMAL_TEXT.test(text)).toBe(true);
    }
    for (const text of ['', '.5', '5.', '1.2.3', '1,2.3', '-1', '1e3', ' 1', '1 ', '１２']) {
      expect(DECIMAL_TEXT.test(text)).toBe(false);
    }
  });

  it('AMBIGUOUS_GROUPED matches one to three non-zero-start digits and three decimals', () => {
    for (const text of ['1.500', '1,500', '12.345', '999,000', '999.999', '100.000']) {
      expect(AMBIGUOUS_GROUPED.test(text)).toBe(true);
    }
    for (const text of ['0.500', '1.50', '12,5', '1234,567', '1.5000', '1500', '01.500']) {
      expect(AMBIGUOUS_GROUPED.test(text)).toBe(false);
    }
  });
});
