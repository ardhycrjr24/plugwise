import { describe, expect, it } from 'vitest';

import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH } from '@/domain/models/limits';
import { codePointLength, isWhitespaceOnly, trimText } from '@/domain/validation/text';

describe('codePointLength', () => {
  it('counts BMP characters one each', () => {
    expect(codePointLength('')).toBe(0);
    expect(codePointLength('AC')).toBe(2);
    expect(codePointLength('Kulkas é')).toBe(8);
  });

  it('counts astral characters as one code point', () => {
    expect(codePointLength('😀')).toBe(1);
    expect('😀'.length).toBe(2);
    expect(codePointLength('a😀b')).toBe(3);
  });

  it('counts each combining mark as its own code point', () => {
    expect(codePointLength('e\u0301')).toBe(2);
  });

  it('counts a lone surrogate as one code point', () => {
    expect(codePointLength('\uD83D')).toBe(1);
  });

  it('shows the name limit boundary in code points, not UTF-16 units', () => {
    const atLimit = '😀'.repeat(MAX_NAME_LENGTH);
    const overLimit = '😀'.repeat(MAX_NAME_LENGTH + 1);
    expect(atLimit.length).toBeGreaterThan(MAX_NAME_LENGTH);
    expect(codePointLength(atLimit)).toBe(MAX_NAME_LENGTH);
    expect(codePointLength(overLimit)).toBe(MAX_NAME_LENGTH + 1);
    expect(codePointLength(overLimit) > MAX_NAME_LENGTH).toBe(true);
    expect(codePointLength(atLimit) > MAX_NAME_LENGTH).toBe(false);
  });

  it('shows the description limit boundary in code points', () => {
    expect(codePointLength('😀'.repeat(MAX_DESCRIPTION_LENGTH))).toBe(MAX_DESCRIPTION_LENGTH);
    expect(codePointLength('😀'.repeat(MAX_DESCRIPTION_LENGTH + 1))).toBe(
      MAX_DESCRIPTION_LENGTH + 1
    );
  });
});

describe('isWhitespaceOnly', () => {
  it.each([
    ['empty string', ''],
    ['spaces', '   '],
    ['non-breaking space U+00A0', '\u00A0'],
    ['tab', '\t'],
    ['carriage return', '\r'],
    ['line feed', '\n'],
    ['mixed whitespace', ' \t\r\n\u00A0 '],
    ['other Unicode spaces', '\u2003\u2028\u3000\uFEFF'],
  ])('is true for %s', (_label, value) => {
    expect(isWhitespaceOnly(value)).toBe(true);
  });

  it.each([['AC'], [' AC '], ['\u00A0x\u00A0'], ['a b'], ['😀'], ['0']])(
    'is false for %j',
    (value) => {
      expect(isWhitespaceOnly(value)).toBe(false);
    }
  );
});

describe('trimText', () => {
  it('removes leading and trailing whitespace including U+00A0 and line breaks', () => {
    expect(trimText(' \t\u00A0AC\r\n ')).toBe('AC');
  });

  it('keeps interior whitespace', () => {
    expect(trimText('  Air  \u00A0 Conditioner\n2  ')).toBe('Air  \u00A0 Conditioner\n2');
  });

  it('returns an empty string for whitespace-only input', () => {
    expect(trimText(' \u00A0\n')).toBe('');
  });

  it('returns trimmed-free text unchanged', () => {
    expect(trimText('😀 ok')).toBe('😀 ok');
  });
});
