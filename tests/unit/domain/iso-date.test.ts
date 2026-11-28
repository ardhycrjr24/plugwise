import { describe, expect, it } from 'vitest';

import { isIsoDateTimeWithZone } from '@/domain/validation/iso-date';

describe('isIsoDateTimeWithZone', () => {
  it.each([
    '2026-01-31T10:20:30Z',
    '2026-01-31T10:20:30.123Z',
    '2026-01-31T10:20:30.1Z',
    '2026-01-31T10:20:30+07:00',
    '2026-01-31T10:20:30-05:30',
    '2026-01-31T10:20:30.500+00:00',
    '2026-01-31T23:59:59Z',
    '2026-01-31T00:00:00Z',
    '2024-02-29T12:00:00Z',
    '2000-02-29T12:00:00Z',
    '2026-04-30T12:00:00Z',
    '2026-12-31T12:00:00Z',
    '2026-02-28T12:00:00Z',
    new Date(0).toISOString(),
  ])('accepts %s', (value) => {
    expect(isIsoDateTimeWithZone(value)).toBe(true);
  });

  it.each([
    ['missing zone designator', '2026-01-31T10:20:30'],
    ['fraction without zone', '2026-01-31T10:20:30.123'],
    ['offset without colon', '2026-01-31T10:20:30+0700'],
    ['hour-only offset', '2026-01-31T10:20:30+07'],
    ['lowercase z', '2026-01-31T10:20:30z'],
    ['lowercase t', '2026-01-31t10:20:30Z'],
    ['space separator', '2026-01-31 10:20:30Z'],
    ['date only', '2026-01-31'],
    ['missing seconds', '2026-01-31T10:20Z'],
    ['trailing fraction dot', '2026-01-31T10:20:30.Z'],
    ['surrounding space', ' 2026-01-31T10:20:30Z '],
    ['garbage', 'not a date'],
    ['empty string', ''],
    ['February 30', '2026-02-30T10:00:00Z'],
    ['February 29 in a non-leap year', '2026-02-29T10:00:00Z'],
    ['February 29 in 1900', '1900-02-29T10:00:00Z'],
    ['April 31', '2026-04-31T10:00:00Z'],
    ['month 00', '2026-00-10T10:00:00Z'],
    ['month 13', '2026-13-10T10:00:00Z'],
    ['day 00', '2026-01-00T10:00:00Z'],
    ['day 32', '2026-01-32T10:00:00Z'],
    ['hour 24', '2026-01-31T24:00:00Z'],
    ['minute 60', '2026-01-31T10:60:00Z'],
    ['second 60', '2026-01-31T10:20:60Z'],
    ['second 61', '2026-01-31T10:20:61Z'],
    ['offset hour 24', '2026-01-31T10:20:30+24:00'],
    ['offset minute 60', '2026-01-31T10:20:30+07:60'],
  ])('rejects %s', (_label, value) => {
    expect(isIsoDateTimeWithZone(value)).toBe(false);
  });

  it.each([[null], [undefined], [0], [1700000000000], [{}], [[]], [new Date(0)], [true]])(
    'rejects non-string %j',
    (value) => {
      expect(isIsoDateTimeWithZone(value)).toBe(false);
    }
  );
});
